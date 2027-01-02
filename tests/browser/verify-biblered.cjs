#!/usr/bin/env node
/**
 * verify-biblered.cjs — 読書画面の「ヘブライ語で読む」（/biblered、キュー #988・#1003）の検証。読書画面は1つで、旧約は赤系・新約は緑系
 *
 * 公開のゲートは閉じたまま（false）なので、Z 以外はテストの中だけで開ける（lib/red-gate.cjs）。/api/biblered/* は public/_worker.js をそのまま通し、
 * Supabase の応答だけを模擬する（実プロジェクトには接続しない）。中身は配置するファイルと同じ（lib/red-dist.cjs）。
 *   Z. 非公開のまま：旧約の選択も「ヘブライ語で読む」も出ず、/biblered の URL でヘブライ語が出ない
 *   S. 骨格：マタイ28章と創世記1章で、ヘッダー・下部バー・箇所と読み方の選択・案内の一文が同じ位置・同じ形。違うのは色。赤専用だった部品・重複した入口が無い。右書きは本文だけ
 *   A. 未ログイン：39書それぞれ1章が読め、外への通信が無い
 *   B. 行き来：PC のサイドメニュー・スマホの箇所選択の旧約 → ヘブライ語の同じ箇所。戻る・進む。新約へ
 *   C. 章の移動と戻る・進む、続きの章、節の選択、?w=、範囲外、失敗と再読み込み
 *   D. 色：赤系でコントラストが足りる。黄色・緑が混ざらない
 *   E. 語の詳細（照合済み・下書き・候補の印）。横にはみ出さない。未ログイン・ログイン済みで同じ
 *   F. 英語の画面には旧約の選択を出さない
 *   G. 七十人訳との行き来（#995）：同じ箇所（番号の読み替え）、戻る、題
 *   H. 文の構造（#989）
 *   I. ケティヴ／ケレと母音記号の切替（#991）
 * 実行：node tests/browser/verify-biblered.cjs  （SHOTS=<dir> でスクリーンショットを保存、ONLY=S,G で節を絞る）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInContext } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { BOOKS, chapter } = require('./lib/red-dist.cjs');
const { redGate } = require('./lib/red-gate.cjs');
const SHOTS = process.env.SHOTS || '', ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const PC = { width: 1400, height: 900 }, TAB = { width: 820, height: 1000 }, PHONE = { width: 390, height: 844 }, SMALL = { width: 320, height: 640 };
const SIZES = [['pc', PC], ['phone', PHONE]];
let ng = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && d !== undefined ? '  — ' + JSON.stringify(d) : ''}`); };
const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hue = ([r, g, b]) => { const M = Math.max(r, g, b), m = Math.min(r, g, b); if (M - m < 12) return null; const h = M === r ? ((g - b) / (M - m)) % 6 : M === g ? (b - r) / (M - m) + 2 : (r - g) / (M - m) + 4; return (h * 60 + 360) % 360; };
const isRed = (c) => { const h = hue(c); return h !== null && h < 30; };
const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number).slice(0, 3);

(async () => {
  const gate = await redGate(), shut = await redGate({ open: false });
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  async function open(vp, { login, closed } = {}) {
    const touch = vp.width <= 900;
    const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch, serviceWorkers: 'block', locale: 'ja-JP', reducedMotion: 'reduce' });
    if (login) await signInContext(ctx);
    const g = { ...(closed ? shut : gate), state: { down: false } };
    await g.attach(ctx);
    const errors = [], outside = [], page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (q) => { if (!q.url().startsWith(base) && !/^(data|blob):/.test(q.url())) outside.push(q.url()); });
    return { ctx, page, errors, outside };
  }
  const at = (page) => { const u = new URL(page.url()); return u.pathname + u.search; };
  const settled = () => !document.body.classList.contains('app-first-load') && !document.body.classList.contains('chapter-navigation-loading') && getComputedStyle(document.querySelector('#bible-text-area')).opacity === '1';
  /* 見出しの書名は新約と同じ略し方（「申命 6章」） */
  const ready = async (page, h) => { await page.waitForFunction((x) => document.querySelector('#reading-h1')?.textContent === x && document.querySelector('.red-w'), h); await page.waitForFunction(settled); };
  const green = async (page, p) => { if (p) await page.goto(base + p); await page.waitForFunction(() => document.querySelector('#bible-text-area .verse-block')); await page.waitForFunction(settled); };
  const red = async (page, p, h) => { await page.goto(base + '/biblered/' + p); await ready(page, h); };
  const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, name + '.png') }) : null);
  const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const shutPanel = async (page) => { if (await page.locator('#heb-detail').count()) { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('#heb-detail') && !(history.state && history.state.__heb)); } };
  const word = async (page, id) => { await shutPanel(page); await page.locator(`.red-w[data-red-w="${id}"]`).click(); await page.waitForSelector('#heb-detail .red-d-ms'); };
  const verse = async (page, v) => { await shutPanel(page); await page.locator(`.red-vj[data-v="${v}"]`).first().click(); };
  const openModes = async (page, phone) => {
    if (phone) { await page.evaluate(() => _openMobileModePicker()); return page.locator('#mobile-mode-picker'); }
    await page.evaluate(() => openSidebar()); return page.locator('#sb-mode-list-l0');
  };
  const jobs = [];
  const job = (sec, f) => { if (!ONLY.length || ONLY.includes(sec)) jobs.push([sec, f]); };

  job('Z', async () => {
    const { ctx, page, errors } = await open(PHONE, { closed: true });
    await green(page, '/GEN/1');
    check('Z 非公開：旧約の題・読み方の一覧にヘブライ語の入口が無い', !/七十人訳/.test(await page.title()) && !/ヘブライ語/.test(await (await openModes(page, true)).innerText()));
    await page.keyboard.press('Escape');
    await green(page, '/MAT/5');
    await page.evaluate(() => _openMobileBookPicker());
    check('Z 非公開：箇所の選択に旧約が出ない（PC のメニューも）', !await page.locator('#mbp-section').isVisible() && await page.evaluate(() => document.querySelector('#sb-ot-row').style.display === 'none'));
    /* 本番では Worker が 404 を返す（tests/verify-biblered-worker.mjs）。画面側だけで見ても、ヘブライ語は出ない */
    await page.goto(base + '/biblered/GEN/1'); await green(page);
    check('Z 非公開：画面側も /biblered を読まない（ヘブライ語が出ない）', await page.locator('.red-w').count() === 0 && await page.evaluate(() => _transA) !== 'HEBREW_TEXT');
    check('Z 非公開：データの API は 404', await page.evaluate(() => fetch('/api/biblered/GEN/1.json').then((r) => r.status)) === 404);
    check('Z エラーが無い', !errors.length, errors);
    await ctx.close();
  });

  /* S：同じ部品の位置・大きさ・字の形を2つの画面で測って比べる */
  const PARTS = ['.app-header', '#global-breadcrumb', '#mobile-menu-btn', '#mobile-location-btn', '#mobile-more-btn', '#mobile-pill', '#mobile-pill-more', '.first10s-tap-note', '.guide-entry-note', '#main-reading-area', '.chapter-block'];
  for (const [name, vp] of [['pc', PC], ['tab', TAB], ['phone', PHONE], ['small', SMALL]]) job('S', async () => {
    const { ctx, page, errors } = await open(vp);
    const phone = vp.width <= 760;
    const measure = () => page.evaluate((parts) => {
      const k = getComputedStyle(document.documentElement);
      return {
        box: Object.fromEntries(parts.map((s) => { const e = document.querySelector(s), r = e && e.getBoundingClientRect(), c = e && getComputedStyle(e); return [s, r && r.width ? [Math.round(r.left), Math.round(r.top), s === '.chapter-block' || s === '#global-breadcrumb' || s === '.guide-entry-note' ? 0 : Math.round(r.width), s === '.chapter-block' ? 0 : Math.round(r.height), c.fontSize, c.fontFamily].join('|') : '-']; })),
        note: [...document.querySelectorAll('.first10s-tap-note, .guide-entry-note')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()),
        accent: k.getPropertyValue('--accent').trim(), t: document.documentElement.dataset.testament, dir: getComputedStyle(document.body).direction,
      };
    }, PARTS);
    const probe = () => page.evaluate(() => { const e = document.createElement('i'); e.style.color = 'var(--accent)'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; });
    await green(page, '/MAT/28'); const nt = await measure(), ntc = rgb(await probe()); await shot(page, `skeleton-${name}-mat28`);
    await red(page, 'GEN/1', '創世記 1章'); const ot = await measure(), otc = rgb(await probe()); await shot(page, `skeleton-${name}-gen1`);
    /* PC の案内の一文は、右隣の「使い方」と言語が出ない分だけ右へ寄る。有無と文だけを比べる */
    for (const m of [nt, ot]) if (m.box['.guide-entry-note'] !== '-') m.box['.guide-entry-note'] = '有り';
    /* 中央の箇所ボタンは書名の長さで幅が変わる。真ん中の位置で比べる */
    for (const m of [nt, ot]) { const k = '#mobile-location-btn', x = m.box[k].split('|'); if (x.length > 1) m.box[k] = [Math.round((Number(x[0]) + Number(x[2]) / 2) / 2), x[1], ...x.slice(3)].join('|'); }
    check(`S ${name}：マタイ28章と創世記1章で、部品の有無・位置・大きさ・字の形が同じ`, JSON.stringify(nt.box) === JSON.stringify(ot.box), PARTS.filter((p) => nt.box[p] !== ot.box[p]).map((p) => [p, nt.box[p], ot.box[p]]));
    check(`S ${name}：案内の一文が同じで、1つだけ`, nt.note.length === 1 && JSON.stringify(nt.note) === JSON.stringify(ot.note) && nt.note[0] === '語をタップすると、原語と語義が見られます', [nt.note, ot.note]);
    check(`S ${name}：配色だけが替わる（新約＝緑系、旧約＝赤系）`, nt.t === 'nt' && ot.t === 'ot' && hue(ntc) > 80 && hue(ntc) < 170 && isRed(otc), [ntc, otc]);
    check(`S ${name}：赤専用だった帯・章の選択・大きな見出し・橙の線・製品名が無い`, await page.evaluate(() => !document.querySelector('[class^="br-"], [id^="br-"], #ot-bridge-red, #ot-bridge-title') && !/BibleRed/.test(document.querySelector('.app-header').innerText + document.querySelector('#bible-text-area').innerText) && document.querySelectorAll('h1').length === 1 && document.querySelector('h1').classList.contains('app-vh') && getComputedStyle(document.querySelector('.app-header')).borderBottomWidth !== '2px'));
    check(`S ${name}：画面は左書き、右書きは本文だけ`, ot.dir === 'ltr' && await page.evaluate(() => [...document.querySelectorAll('body *')].every((e) => getComputedStyle(e).direction === 'ltr' || e.closest('.red-text'))) && await page.locator('.red-text').evaluate((e) => getComputedStyle(e).direction) === 'rtl');
    check(`S ${name}：言語の切り替え・使い方ガイドは出ない`, await page.evaluate(() => [...document.querySelectorAll('#header-lang-toggle, .fab-lang-row, .mmi-lang, #guide-open-btn, .guide-entry')].every((e) => !e.getClientRects().length)));
    check(`S ${name}：横にはみ出さない`, await wide(page) <= 0, await wide(page));
    const list = await openModes(page, vp.width <= 900), rows = await list.locator('.app-menu-item').allInnerTexts();
    check(`S ${name}：母音記号と七十人訳が、読み方の一覧に1つずつある`, rows.filter((x) => /母音記号/.test(x)).length === 1 && rows.filter((x) => /七十人訳で見る/.test(x)).length === 1 && await list.locator('[data-heb-points]').isVisible(), rows);
    if (phone) check(`S ${name}：下部バーは箇所・読み方・⋯`, /創世記 1章/.test(await page.locator('#mobile-pill-loc').innerText()) && /ヘブライ語で読む/.test(await page.locator('#mobile-pill-mode').innerText()));
    check(`S ${name}：エラーが無い`, !errors.length, errors);
    await ctx.close();
  });

  const all = Object.keys(BOOKS);
  for (let k = 0; k < 3; k++) job('A', async () => {
    const { ctx, page, errors, outside } = await open(PC), bad = [], mine = all.filter((_, i) => i % 3 === k);
    for (const b of mine) {
      const c = BOOKS[b];
      await page.goto(`${base}/biblered/${b}/${c}`);
      await page.waitForSelector('.red-w').catch(() => {});
      const words = await page.locator(`.chapter-block[data-chapter="${c}"] .red-w`).count();
      const want = chapter(b, c).verses.reduce((s, v) => s + v.words.filter((w) => w.m.some((m) => !m.e && m.t)).length, 0);
      if (words !== want) bad.push([b, c, words, want]);
    }
    check(`A 未ログインで ${mine.join('・')}（各書の最後の章）の全部の語が出る`, !bad.length, bad);
    check(`A（${k + 1}/3）外（Supabase を含む）への通信が無い・エラーが無い`, !outside.length && !errors.length, [outside.slice(0, 3), errors]);
    await ctx.close();
  });

  for (const login of [false, true]) job('B', async () => {
    const who = login ? 'ログイン済み' : '未ログイン', T = (s) => `B PC・${who}：${s}`;
    const { ctx, page, errors } = await open(PC, { login });
    await green(page, '/ROM/8');
    await page.evaluate(() => openSidebar());
    await page.locator('#sb-ot-row').click();
    await page.locator('#sb-book-list .sb-row', { hasText: '申命記' }).click();
    await page.locator('#sb-ch-grid .sb-ch-btn', { hasText: /^6$/ }).click();
    await ready(page, '申命 6章');
    check(T('旧約の申命記6章 → /biblered/DEU/6'), at(page) === '/biblered/DEU/6', at(page));
    await page.goBack(); await green(page);
    check(T('戻る1回で元の箇所（ローマ8章）・緑系に戻る'), at(page) === '/ROM/8' && await page.evaluate(() => document.documentElement.dataset.testament) === 'nt', at(page));
    await page.goForward(); await ready(page, '申命 6章');
    check(T('進むでヘブライ語に戻る'), at(page) === '/biblered/DEU/6');
    await page.evaluate(() => openSidebar());
    await page.locator('#sb-nt-row').click();
    await page.locator('#sb-book-list .sb-row', { hasText: 'ヨハネの福音書' }).or(page.locator('#sb-book-list .sb-row', { hasText: /^ヨハネ/ })).first().click();
    await page.locator('#sb-ch-grid .sb-ch-btn', { hasText: /^3$/ }).click();
    await page.waitForURL('**/JHN/3'); await green(page);
    check(T('新約のヨハネ3章 → 緑系・口語訳'), at(page) === '/JHN/3' && await page.evaluate(() => document.documentElement.dataset.testament + _transA) === 'ntJA1955', at(page));
    await page.goBack(); await ready(page, '申命 6章');
    check(T('新約から戻ると申命記6章'), at(page) === '/biblered/DEU/6');
    check(T('エラーが無い'), !errors.length, errors);
    await ctx.close();
  });
  job('B', async () => {
    const { ctx, page, errors } = await open(PHONE);
    await green(page, '/MAT/5');
    const openPick = () => page.evaluate(() => _openMobileBookPicker());
    await openPick();
    await page.locator('#mbp-section [data-section="ot"]').click();
    await page.locator('#mbp-col-book button', { hasText: '詩篇' }).click();
    await page.locator('#mbp-col-ch button', { hasText: /^51$/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('#mbp-col-verse button').length > 0);
    check('B スマホ：詩篇51篇の節の列は口語訳の番号（19節まで）', await page.locator('#mbp-col-verse button').count() === 19, await page.locator('#mbp-col-verse button').count());
    await page.locator('#mbp-col-verse button', { hasText: /^10$/ }).click();
    await ready(page, '詩篇 51章');
    check('B スマホ：節まで引き継ぐ（/biblered/PSA/51/10、10節が選択中で見えている）', at(page) === '/biblered/PSA/51/10' && await page.evaluate(() => { const e = document.querySelector('.red-v.is-sel'), r = e && e.getBoundingClientRect(); return !!e && e.dataset.v === '10' && r.top < innerHeight && r.bottom > 0; }), at(page));
    await page.goBack(); await green(page);
    check('B スマホ：戻る1回で元の箇所（マタイ5章）、選択は閉じている', at(page) === '/MAT/5' && await page.evaluate(() => !document.querySelector('#mobile-book-picker').classList.contains('mbp-open')), at(page));
    await openPick();
    await page.locator('#mbp-section [data-section="ot"]').click();
    await page.locator('#mbp-open-chapter').click();
    await ready(page, '創世記 1章');
    check('B スマホ：「1章を開く」→ /biblered/GEN/1', at(page) === '/biblered/GEN/1');
    await page.goBack(); await green(page);
    check('B スマホ：章で開いたときも戻る1回', at(page) === '/MAT/5', at(page));
    await openPick();
    await page.locator('#mbp-section [data-section="ot"]').click();
    await page.locator('#mbp-section [data-section="nt"]').click();
    await page.locator('#mbp-col-ch button', { hasText: /^6$/ }).click();
    await page.locator('#mbp-open-chapter').click();
    await page.waitForURL('**/MAT/6');
    check('B スマホ：新約の選択はこれまでどおり', at(page) === '/MAT/6');
    check('B スマホ：エラーが無い', !errors.length, errors);
    await ctx.close();
  });

  job('C', async () => {
    const { ctx, page, errors } = await open(PC);
    await red(page, 'GEN/1', '創世記 1章');
    await page.locator('.gbc-ch-arrow').last().click(); await ready(page, '創世記 2章');
    await page.locator('.chapter-block[data-chapter="2"] .red-vj[data-v="4"]').click();
    check('C 節の選択は URL に入り、履歴は積まない', at(page) === '/biblered/GEN/2/4', at(page));
    await page.goBack(); await ready(page, '創世記 1章');
    check('C 戻るで1章', at(page) === '/biblered/GEN/1', at(page));
    await page.goForward(); await ready(page, '創世記 2章');
    check('C 進むで2章4節', at(page) === '/biblered/GEN/2/4' && await page.locator('.red-v.is-sel').getAttribute('data-v') === '4', at(page));
    /* 続きの章（新約と同じ自動の読み足し） */
    await red(page, 'RUT/1', 'ルツ 1章');
    await page.evaluate(() => { const a = document.querySelector('#main-reading-area'); a.scrollTop = a.scrollHeight; });
    await page.waitForSelector('.chapter-block[data-chapter="2"] .red-w');
    check('C 下まで読むと次の章が続く・出典は終わりに1つだけ', await page.locator('.chapter-block[data-chapter="2"] .red-w').count() === chapter('RUT', 2).verses.reduce((s, v) => s + v.words.filter((w) => w.m.some((m) => !m.e && m.t)).length, 0) && await page.locator('.heb-foot').count() === 1 && await page.locator('.chapter-block').last().locator('.heb-foot').count() === 1);
    await page.locator('.chapter-block[data-chapter="2"] .red-vj[data-v="3"]').click();
    check('C 続きの章の節を選ぶと、その章の URL・その章の木', at(page) === '/biblered/RUT/2/3' && await page.locator('.red-v.is-sel').count() === 1 && /2:3/.test(await page.locator('#heb-detail').innerText()), at(page));
    /* 検索から来た語（?w=） */
    const id = chapter('GEN', 6).verses.find((v) => v.v === 18).words[1].id, other = chapter('GEN', 6).verses.find((v) => v.v === 18).words[3].id;
    await red(page, `GEN/6/18?w=${id}`, '創世記 6章');
    check('C ?w= でその語の詳細が開いていて、見えている', await page.locator('.red-w.on').getAttribute('data-red-w') === id && await page.evaluate(() => document.querySelector('.red-w.on').getBoundingClientRect().bottom <= document.querySelector('#bottom-depth-panel').getBoundingClientRect().top) && at(page) === `/biblered/GEN/6/18?w=${id}`, at(page));
    await page.locator(`.red-w[data-red-w="${other}"]`).click();
    check('C 別の語を選ぶと ?w= が外れる', at(page) === '/biblered/GEN/6/18', at(page));
    await red(page, 'GEN/1?w=o99999999999', '創世記 1章');
    check('C この章に無い語は URL から外す', at(page) === '/biblered/GEN/1' && await page.locator('#heb-detail').count() === 0, at(page));
    /* 範囲外・失敗 */
    for (const p of ['GEN/99', 'PSA/151', 'JOL/4']) { await page.goto(`${base}/biblered/${p}`); await page.waitForSelector('.heb-msg'); check(`C 無い章（${p}）`, /ありません/.test(await page.locator('#bible-text-area').innerText())); }
    await red(page, 'GEN/1/99', '創世記 1章');
    check('C 無い節は章を開く', at(page) === '/biblered/GEN/1', at(page));
    await page.goto(base + '/biblered'); await ready(page, '創世記 1章');
    check('C 箇所なしは創世記1章', at(page) === '/biblered/GEN/1', at(page));
    await page.goto(base + '/biblered/ROM/1/5'); await page.waitForURL('**/ROM/1/5'); await green(page);
    check('C 新約の箇所は新約の表示', await page.evaluate(() => document.documentElement.dataset.testament) === 'nt');
    let down = true;
    await ctx.route('**/api/biblered/RUT/3.json', (r) => (down ? r.fulfill({ status: 502, body: '{}' }) : r.fallback()));
    await page.goto(base + '/biblered/RUT/3'); await page.waitForSelector('[data-heb="retry"]');
    check('C 失敗の文', /読み込めませんでした/.test(await page.locator('#bible-text-area').innerText()));
    down = false;
    await page.locator('[data-heb="retry"]').click(); await ready(page, 'ルツ 3章');
    check('C もう一度読み込むと出る', await page.locator('.red-w').count() > 0);
    check('C エラーが無い', !errors.length, errors);
    await ctx.close();
  });

  const seen = {};
  for (const [name, vp] of SIZES) for (const login of [false, true]) job('E', async () => {
    const tag = `${name}・${login ? 'ログイン済み' : '未ログイン'}`, phone = name === 'phone';
    const { ctx, page, errors } = await open(vp, { login });
    await red(page, 'DEU/6', '申命 6章');
    if (!login) await shot(page, `hebrew-${name}-deu6`);
    check(`E ${tag}：申命記6章の語の並びがデータと一致`, await page.evaluate(() => [...document.querySelectorAll('.chapter-block[data-chapter="6"] .red-w')].map((w) => w.dataset.redW).join()) === chapter('DEU', 6).verses.flatMap((v) => v.words.filter((w) => w.m.some((m) => !m.e && m.t)).map((w) => w.id)).join());
    const d = chapter('DEU', 6), words = d.verses.flatMap((v) => v.words);
    const main = (w) => [...w.m].reverse().find((m) => !m.e && !/^S/.test(m.mo || ''));
    for (const [label, f] of [['照合済み', (m) => m.se && d.senses[m.se][2] === 1], ['下書き', (m) => m.se && d.senses[m.se][2] !== 1], ['候補', (m) => m.un && m.uc]]) {
      const w = words.find((x) => main(x) && f(main(x)));
      if (!w) { check(`E ${tag}：${label} の語がある`, false); continue; }
      await word(page, w.id);
      check(`E ${tag}：「${label}」の印`, (await page.locator('#heb-detail .red-d-dl dd').first().locator('.red-tag').first().innerText()) === label);
      if (!phone) check(`E ${tag}：選んだ語（${label}）が詳細に隠れない`, await page.evaluate(() => document.querySelector('.red-w.on').getBoundingClientRect().bottom <= document.querySelector('#bottom-depth-panel').getBoundingClientRect().top + 1));
      check(`E ${tag}：横にはみ出さない（${label}）`, await wide(page) <= 0);
    }
    seen[tag] = await page.locator('#heb-detail').innerText();
    if (!login) await shot(page, `hebrew-${name}-word`);
    const look = (sels) => page.evaluate((list) => {
      const num = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const bg = (e) => { for (; e; e = e.parentElement) { const b = num(getComputedStyle(e).backgroundColor); if (b.length === 3 || b[3] === 1) return b.slice(0, 3); } return [255, 255, 255]; };
      const colors = new Set();
      for (const e of document.querySelectorAll('body, body *')) { if (!e.getClientRects().length) continue; const k = getComputedStyle(e); for (const p of ['color', 'backgroundColor', 'borderTopColor', 'borderBottomColor']) { const v = num(k[p]); if (/^rgb/.test(k[p]) && (v.length === 3 || v[3] > 0)) colors.add(v.slice(0, 3).join()); } }
      return { pairs: list.map((s) => { const e = document.querySelector(s); return [num(getComputedStyle(e).color).slice(0, 3), bg(e)]; }), colors: [...colors] };
    }, sels);
    const a = await look(['.red-d-w', '.red-w.on']);
    check(`D ${tag}：詳細の語は赤系で 4.5:1 以上（${contrast(...a.pairs[0]).toFixed(2)}）`, contrast(...a.pairs[0]) >= 4.5 && isRed(a.pairs[0][0]), a.pairs[0]);
    check(`D ${tag}：選択中の語は赤の地で 4.5:1 以上`, contrast(...a.pairs[1]) >= 4.5 && isRed(a.pairs[1][1]), a.pairs[1]);
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('#heb-detail'));
    check(`E ${tag}：Esc で詳細を閉じると語に戻る`, await page.evaluate(() => document.activeElement.matches('.red-w') && !document.querySelector('.red-w.on')));
    const list = await openModes(page, phone), cur = phone ? '#mobile-mode-picker .mmp-row.current' : '#sb-mode-list-l0 .sb-row.active';
    await list.locator('.app-menu-item').first().waitFor();
    const m = await look([cur]);
    check(`D ${tag}：読み方の選択中の行は赤系で 4.5:1 以上（${contrast(...m.pairs[0]).toFixed(2)}）`, contrast(...m.pairs[0]) >= 4.5 && isRed(m.pairs[0][0]), m.pairs[0]);
    /* 黄・黄土・緑のはっきりした色（彩りのある 35〜170 度）が無いこと。灰色に近い中立色は除く */
    const odd = [...a.colors, ...m.colors].map((x) => x.split(',').map(Number)).filter((x) => { const h = hue(x); return h !== null && Math.max(...x) - Math.min(...x) > 24 && h >= 35 && h <= 170; });
    check(`D ${tag}：黄色・緑が混ざらない`, !odd.length, odd);
    for (const [p, h] of [['DEU/12', '申命 12章'], ['PSA/119', '詩篇 119章']]) {
      await red(page, p, h);
      await page.locator('.red-w').nth(3).click(); await page.waitForSelector('#heb-detail');
      check(`E ${tag}：${p} が横にはみ出さない`, await wide(page) <= 0, await wide(page));
      if (phone) { await page.goBack(); await page.waitForFunction(() => !document.querySelector('#heb-detail')); check(`E ${tag}：${p} 端末の「戻る」は詳細だけを閉じる`, at(page) === '/biblered/' + p, at(page)); }
    }
    check(`E ${tag}：エラーが無い`, !errors.length, errors);
    await ctx.close();
  });

  job('F', async () => {
    const { ctx, page } = await open(PHONE);
    await page.goto(base + '/en/ROM/1');
    await page.waitForFunction(() => document.querySelector('#bible-text-area')?.innerText.length > 200 && window.I18N && I18N.lang === 'en');
    await page.evaluate(() => _openMobileBookPicker());
    check('F 英語の画面：旧約の選択を出さない', !await page.locator('#mbp-section').isVisible() && await page.evaluate(() => document.querySelector('#sb-ot-row').style.display === 'none'));
    await red(page, 'GEN/1', '創世記 1章');
    check('F 英語を選んでいても /biblered は日本語の画面で出て、選んだ言語は変わらない', await page.evaluate(() => I18N.lang + localStorage.getItem('app_lang')) === 'jaen');
    await green(page, '/GEN/1').catch(() => {});
    check('F 英語の画面の旧約には「七十人訳」の印も入口も出ない', !/七十人訳/.test(await page.title()) && !/ヘブライ語/.test(await (await openModes(page, true)).innerText()), await page.title());
    await ctx.close();
  });

  for (const [name, vp] of SIZES) job('G', async () => {
    const phone = name === 'phone', { ctx, page, errors, outside } = await open(vp);
    const pick = async (text) => { const l = await openModes(page, phone); await l.locator('.app-menu-item', { hasText: text }).click(); };
    const lxx = (p) => page.waitForURL('**' + p).then(() => page.waitForFunction(() => /ποιμαίνει|[α-ω]{3}/.test(document.querySelector('#bible-text-area').innerText))).then(() => page.waitForFunction(settled));
    await red(page, 'PSA/23', '詩篇 23章');
    await pick('七十人訳で見る'); await lxx('/PSA/22/GR');
    check(`G ${name}：詩篇23篇 → 七十人訳の22篇。同じ詩（主は牧者）がギリシャ語で開く`, /ποιμαίνει/.test(await page.locator('#bible-text-area').innerText()), at(page));
    check(`G ${name}：題・箇所の表示で七十人訳と分かる。赤系のまま`, (await page.title()) === '詩篇 22章（七十人訳）｜BibleGreen' && (await page.locator(phone ? '#mobile-location-label' : '#global-breadcrumb').textContent()).includes('（七十人訳）') && await page.evaluate(() => document.documentElement.dataset.testament) === 'ot', await page.title());
    check(`G ${name}：横にはみ出さない`, await wide(page) <= 0);
    await shot(page, `bridge-${name}-lxx`);
    await page.goBack(); await ready(page, '詩篇 23章');
    check(`G ${name}：戻る1回でヘブライ語の23篇`, at(page) === '/biblered/PSA/23', at(page));
    await page.goForward(); await lxx('/PSA/22/GR');
    await pick('ヘブライ語で読む'); await ready(page, '詩篇 23章');
    check(`G ${name}：七十人訳の22篇 → ヘブライ語の23篇`, at(page) === '/biblered/PSA/23', at(page));
    await page.goBack(); await lxx('/PSA/22/GR');
    check(`G ${name}：戻る1回で七十人訳の22篇`, at(page) === '/PSA/22/GR', at(page));
    for (const [from, h, to] of [['PSA/51/3', '詩篇 51章', '/PSA/50/5/GR'], ['PSA/10', '詩篇 10章', '/PSA/9/22/GR']]) {
      await red(page, from, h); await shutPanel(page); await pick('七十人訳で見る');
      await page.waitForURL('**' + to).catch(() => {});
      check(`G ${name}：節も番号を読み替えて渡す（${from} → ${to}）`, at(page) === to, at(page));
    }
    await green(page, '/PSA/23');
    check(`G ${name}：日本語訳の旧約にも七十人訳の印`, (await page.title()) === '詩篇 23章（七十人訳）｜BibleGreen', await page.title());
    await pick('ヘブライ語で読む'); await ready(page, '詩篇 23章');
    check(`G ${name}：日本語訳の番号は読み替えない（23篇 → 23篇）`, at(page) === '/biblered/PSA/23', at(page));
    await green(page, '/ROM/8');
    check(`G ${name}：新約には入口も印も出ない`, !/七十人訳/.test(await page.title()) && !/ヘブライ語/.test(await (await openModes(page, phone)).innerText()));
    check(`G ${name}：エラーが無い・外への通信が無い`, !errors.length && !outside.length, [errors, outside.slice(0, 3)]);
    await ctx.close();
  });

  /* 回線が遅いときに、読み込みの間に残っている前の章が「いまの章」として拾われて、箇所がずれないこと（詩篇22 → 23） */
  job('G', async () => {
    const { ctx, page, errors } = await open(PHONE);
    await ctx.route('**/bible_data/lxx/**', async (r) => { await new Promise((ok) => setTimeout(ok, 400)); await r.fallback(); });
    await red(page, 'PSA/23', '詩篇 23章');
    await (await openModes(page, true)).locator('.app-menu-item', { hasText: '七十人訳で見る' }).click();
    const greek = () => page.waitForFunction(() => /[α-ω]{3}/.test(document.querySelector('#bible-text-area').innerText));
    await greek(); await page.goBack(); await page.waitForSelector('.red-w'); await page.goForward(); await greek(); await page.waitForFunction(settled);
    check('G 遅い回線で戻る・進むを続けても、箇所がずれない', at(page) === '/PSA/22/GR' && /^詩篇 22章/.test(await page.title()) && /ποιμαίνει/.test(await page.locator('#bible-text-area').innerText()), [at(page), await page.title()]);
    check('G 遅い回線：エラーが無い', !errors.length, errors);
    await ctx.close();
  });

  for (const [name, vp] of SIZES) job('H', async () => {
    const { ctx, page, errors } = await open(vp), side = page.locator('#heb-detail');
    const fits = () => page.evaluate(() => { const s = document.querySelector('#heb-detail').getBoundingClientRect(); return [...document.querySelectorAll('.red-tf,.red-tp,.red-tl')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= s.left && r.right <= s.right + 1; }) && document.documentElement.scrollWidth <= innerWidth; });
    const seenAbove = (v) => page.evaluate((x) => { const p = document.querySelector('#bottom-depth-panel').getBoundingClientRect(), r = document.querySelector(`.red-vj[data-v="${x}"]`).getBoundingClientRect(); return innerWidth <= 768 || (r.top >= 40 && r.bottom <= p.top + 1); }, v);
    const ids = (b, c, v) => chapter(b, c).verses.find((x) => x.v === v).words.flatMap((w) => w.m.map((m) => m.id)).sort().join();
    const shown = () => side.locator('[data-red-tm]').evaluateAll((a) => a.map((e) => e.dataset.redTm).sort().join());
    for (const [b, c, v, h] of [['DEU', 6, 4, '申命 6章'], ['DEU', 17, 12, '申命 17章'], ['DEU', 11, 6, '申命 11章'], ['DEU', 8, 2, '申命 8章'], ['PSA', 1, 1, '詩篇 1章'], ['PSA', 51, 1, '詩篇 51章'], ['PSA', 119, 176, '詩篇 119章']]) {
      await red(page, `${b}/${c}`, h); await verse(page, v);
      check(`H ${name}：${b} ${c}:${v} の節番号 → 節の全部の形態素が木に1回ずつ`, await shown() === ids(b, c, v));
      check(`H ${name}：${b} ${c}:${v} の木が面からはみ出さない・節番号が隠れない`, await fits() && await seenAbove(v));
    }
    await red(page, 'DEU/6', '申命 6章'); await verse(page, 4);
    check(`H ${name}：URL は節のまま・木は右から左`, at(page) === '/biblered/DEU/6/4' && await side.locator('.red-tree').getAttribute('dir') === 'rtl', at(page));
    await shot(page, `syntax-${name}-deu6-4`);
    await shutPanel(page);
    check(`H ${name}：Esc で木を閉じ、節の選択と焦点は残る`, at(page) === '/biblered/DEU/6/4' && await page.evaluate(() => document.activeElement.matches('.red-vj[data-v="4"]')), at(page));
    const w = chapter('DEU', 6).verses.find((x) => x.v === 5).words[4];   /* בְּכָל */
    await word(page, w.id);
    check(`H ${name}：語を押すと、その語の形態素だけに印が付く`, (await side.locator('.red-tw.on').evaluateAll((a) => a.map((e) => e.dataset.redTm).join())) === w.m.map((m) => m.id).join());
    check(`H ${name}：「文の中の位置」`, (await side.locator('[data-red-place]').innerText()) === '文 › 前置詞句 › 前置詞句 › 名詞句', await side.locator('[data-red-place]').innerText());
    check(`H ${name}：道筋の線は選んだ語を含むまとまりだけ`, await side.locator('.red-tn').evaluateAll((a) => a.every((e) => !e.querySelector('ul,.red-tr') || e.classList.contains('is-path') === !!e.querySelector('.red-tw.on'))));
    check(`H ${name}：分かれた語に、内訳の表と同じ役割が付く`, (await side.locator('.red-tw.on .red-tp').allInnerTexts()).join() === '接頭辞,本体');
    await red(page, 'PSA/23', '詩篇 23章'); await verse(page, 1);
    check(`H ${name}：表題と1節が同じ節のときは、節全体の図だと断る`, /23:1 全体のもの/.test(await side.innerText()));
    await red(page, 'GEN/1', '創世記 1章'); await verse(page, 4);
    check(`H ${name}：離れた語がまとまる節では、語順と違うと断る`, /語順と違います/.test(await side.innerText()));
    await red(page, 'ISA/64', 'イザヤ 64章'); await verse(page, 1);
    check(`H ${name}：別の章に分かれる節（イザヤ64:1）も木が欠けない`, await side.locator('[data-red-tm]').count() > ids('ISA', 64, 1).split(',').length && await fits());
    await red(page, 'DEU/6/4', '申命 6章');
    check(`H ${name}：節つきの URL を開いた直後（PC は木、スマホは本文を隠さない）`, await side.locator('.red-tree').count() === (name === 'pc' ? 1 : 0));
    /* 置き直す前の、木の無いデータ */
    await ctx.route('**/api/biblered/RUT/1.json', (r) => { const { trees, ...d } = structuredClone(chapter('RUT', 1)); delete d.source.syntax; return r.fulfill({ contentType: 'application/json', body: JSON.stringify(d) }); });
    await red(page, 'RUT/1', 'ルツ 1章'); await verse(page, 1);
    check(`H ${name}：木の無い古いデータでは節の選択だけ`, at(page) === '/biblered/RUT/1/1' && await side.count() === 0 && await page.locator('.red-v.is-sel').count() === 1, at(page));
    await page.locator('.red-w').nth(3).click();
    check(`H ${name}：木の無い古いデータでは、語の詳細はこれまでどおり`, await side.locator('.red-d-ms').count() === 1 && await side.locator('.red-tree,[data-red-place]').count() === 0);
    check(`H ${name}：エラーが無い`, !errors.length, errors);
    await ctx.close();
  });

  const MARKS = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/;
  for (const [name, vp] of SIZES) job('I', async () => {
    const phone = name === 'phone', { ctx, page, errors } = await open(vp), side = page.locator('#heb-detail');
    const kqWord = (b, c, v, is) => chapter(b, c).verses.find((x) => x.v === v).words.find((w) => w.kq && w.kq[0] === is);
    for (const [b, c, v, is, mark, h, want] of [
      ['RUT', 3, 3, 'q', 'ケレ', 'ルツ 3章', [/שמלתך/, /本文に出しているのは、ケレ/]],
      ['RUT', 3, 5, 'a', 'ケレ', 'ルツ 3章', [/תאמרי/, /書かれていない語を読み足します/]],
      ['GEN', 9, 21, 'k', 'ケティヴ', '創世記 9章', [/אהלה/, /本文に出しているのは、ケティヴ/]],
      ['2SA', 13, 33, 'k', 'ケティヴ', '第二サムエル 13章', [/אם/, /なし（書かれているが、読まない語）/]],
      ['ISA', 52, 5, 'b', 'ケティヴ・ケレ', 'イザヤ 52章', [/子音字が同じ/, /綴りだけの違い/]],
    ]) {
      await red(page, `${b}/${c}`, h);
      const w = kqWord(b, c, v, is);
      check(`I ${name}：${b} ${c}:${v} の語の直後に「${mark}」`, await page.locator(`.red-w[data-red-w="${w.id}"] + .red-kq`).innerText() === mark);
      check(`I ${name}：${b} ${c} の印の数がデータと一致`, await page.locator(`.chapter-block[data-chapter="${c}"] .red-kq`).count() === chapter(b, c).verses.flatMap((x) => x.words).filter((x) => x.kq).length);
      await word(page, w.id);
      const t = (await side.locator('.red-d-kq, .red-d-kq + .red-t-note').allInnerTexts()).join('\n');
      check(`I ${name}：${b} ${c}:${v} の詳細に2つの形と、本文に出ている方`, want.every((r) => r.test(t)) && t.includes(w.kq[2]), t);
      check(`I ${name}：${b} ${c}:${v} ケティヴは子音字だけ`, !MARKS.test(await side.locator('.red-d-kq dd').first().innerText()));
      check(`I ${name}：${b} ${c} 横にはみ出さない`, await wide(page) <= 0);
    }
    await word(page, chapter('ISA', 52).verses[0].words[0].id);
    check(`I ${name}：違いの無い語の詳細には出ない`, await side.locator('.red-d-kq').count() === 0);
    await red(page, 'RUT/3', 'ルツ 3章');
    const ch3 = '.chapter-block[data-chapter="3"] ', text = () => page.locator(ch3 + '.red-w').allInnerTexts(), ids = () => page.locator(ch3 + '.red-w').evaluateAll((a) => a.map((e) => e.dataset.redW).join());
    const loose = await page.locator(ch3 + '[data-red-kq-loose]').allInnerTexts();
    check(`I ${name}：結び付いていない違いは節の番号つきで終わりに出るだけ（ルツ3:12）`, loose.length === 1 && /^12節：ケティヴ אם／ケレ なし/.test(loose[0]) && await page.locator(ch3 + '.red-v[data-v="12"] .red-kq').count() === 0, loose);
    /* 母音記号：読み方の一覧の中で切り替える */
    const toggle = async () => { const l = await openModes(page, phone), b = l.locator('[data-heb-points]'); await b.waitFor(); const before = [await b.getAttribute('aria-pressed'), await b.innerText(), await b.evaluate((e) => { const r = e.getBoundingClientRect(); return r.height >= 40 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })]; return { b, before }; };
    const close = async () => { if (phone) { await page.evaluate(() => _closeMobileModePicker()); await page.waitForFunction(() => !document.querySelector('#app').classList.contains('mobile-picker-open')); } else await page.evaluate(() => closeSidebar()); };
    const before = await text(), idsBefore = await ids(), kq = kqWord('RUT', 3, 3, 'q');
    let t = await toggle();
    check(`I ${name}：はじめは記号つき・オン。押しやすく画面の中にある`, MARKS.test(before.join('')) && t.before[0] === 'true' && /オン/.test(t.before[1]) && t.before[2], t.before);
    await t.b.click(); await close();
    const after = await text();
    check(`I ${name}：オフで全部の語が子音字だけ。語の数・並びはそのまま`, after.every((x) => /^[\u05D0-\u05EA]+$/.test(x)) && await ids() === idsBefore, after.filter((x) => !/^[\u05D0-\u05EA]+$/.test(x)).slice(0, 3));
    await word(page, kq.id);
    check(`I ${name}：オフでも詳細は記号つき・ケレの印は残る・はみ出さない`, MARKS.test(await side.locator('.red-d-w').innerText()) && await page.locator('.red-kq').count() > 0 && await wide(page) <= 0);
    await shutPanel(page); await shot(page, `points-off-${name}-rut3`);
    await page.reload(); await ready(page, 'ルツ 3章');
    t = await toggle();
    check(`I ${name}：開き直してもオフのまま（端末に残る）`, !MARKS.test((await text()).join('')) && t.before[0] === 'false' && /オフ/.test(t.before[1]), t.before);
    await close();
    await page.evaluate(() => { const a = document.querySelector('#main-reading-area'); a.scrollTop = a.scrollHeight; }); await page.waitForSelector('.chapter-block[data-chapter="4"] .red-w');
    check(`I ${name}：続きの章もオフのまま`, !MARKS.test((await page.locator('.chapter-block[data-chapter="4"] .red-w').allInnerTexts()).join('')));
    t = await toggle(); await t.b.click(); await close();
    check(`I ${name}：オンに戻した本文は元と同じ（続きの章にも戻る）`, (await text()).join() === before.join() && MARKS.test((await page.locator('.chapter-block[data-chapter="4"] .red-w').allInnerTexts()).join('')));
    /* 置き直す前の、kq の無いデータ */
    await ctx.route('**/api/biblered/RUT/2.json', (r) => { const d = structuredClone(chapter('RUT', 2)); delete d.source.kq; for (const v of d.verses) { delete v.kq; for (const w of v.words) delete w.kq; } return r.fulfill({ contentType: 'application/json', body: JSON.stringify(d) }); });
    await red(page, 'RUT/2', 'ルツ 2章');
    await page.locator('.red-w').nth(2).click(); await page.waitForSelector('#heb-detail');
    check(`I ${name}：kq の無い古いデータでは印も説明も出ず、ほかは動く`, await page.locator('.chapter-block[data-chapter="2"] :is(.red-kq, [data-red-kq-loose]), .red-d-kq').count() === 0 && await side.locator('.red-d-ms').count() === 1);
    check(`I ${name}：エラーが無い`, !errors.length, errors);
    await ctx.close();
  });

  /* 互いに独立なので4つずつ同時に走らせる。1つが落ちても、ほかは最後まで見る */
  await Promise.all([1, 2, 3, 4].map(async () => { while (jobs.length) { const [sec, f] = jobs.shift(); try { await f(); } catch (e) { check(`${sec} 途中で止まらない`, false, e.stack.split('\n').slice(0, 6).join(' ').slice(0, 600)); } } }));
  if (!ONLY.length || ONLY.includes('E')) check('E 未ログインとログイン済みで詳細が同じ', seen['pc・未ログイン'] === seen['pc・ログイン済み'] && seen['phone・未ログイン'] === seen['phone・ログイン済み'] && !!seen['pc・未ログイン']);
  await browser.close(); srv.close();
  console.log(ng ? `\n${ng}/${n} FAIL` : `\nALL PASS（${n}）`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
