#!/usr/bin/env node
/**
 * verify-v2.cjs — 拡張 v2 の土台（キュー #563）のヘッドレス Chromium 検証
 *
 * extension-v2/ をそのまま読み込み（--load-extension）、次を確かめる。
 *   - パネルが開く（Shadow DOM、右上、ツールバー相当の開閉、折りたたみ、ドラッグ、chrome.storage.local への記憶）
 *   - URL からの箇所の同期（読み込み時と、SPA の URL 書き換え）
 *   - 箇所ピッカーで書・章・節を移動できる。◀ ▶ で節移動（章またぎ・書またぎ）
 *   - LUK 2 のギリシャ語が 1節＝1ブロック＋「ギリシャ語」の行で出る（語の並びは bible_data と一致）
 *   - 語のタップで詳細1行（グロス・レンマ・語形）が出る。値は bible_data と一致
 *   - 取得失敗はエラー表示になり、空のパネルを出さない
 *   - 外部への通信は moreskosh.pages.dev/bible_data への GET だけ
 *   - （#566）「/prep で開く」が表示中の箇所で新しいタブを開く。出典がパネルの末尾に出る。manifest が配布向けの文面・最小の権限
 *   - （#566）サイトの訳文を読み取らない：ソースに DOM 読み取りの API が無い。ページに置いた目印の文字列が、保存・通信・パネルのどこにも出ない
 *
 * 対応サイトのページは中身のない HTML を返す（https://prs.app/ja/bible/luk.2.jdb 等の URL だけ使う）。
 * 章データは既定で本番（https://moreskosh.pages.dev）から取得する。MOCK=1 なら public/bible_data を返す。
 * 実行：node extension-v2/tests/verify-v2.cjs
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const EXT = path.resolve(__dirname, '..');
const ROOT = path.resolve(EXT, '..');
const MOCK = process.env.MOCK === '1';
const MARKER = 'ページ本文の目印XQ7（訳文のつもり）';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const local = (b, c) => JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bible_data/nt', b, `${c}.json`), 'utf8'));

(async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gva2-'));
  const ctx = await chromium.launchPersistentContext(userDir, {
    channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  const reqs = [];
  const timings = [];
  let fail500 = null;     // この章の取得を 500 にする（失敗ケース）
  await ctx.route('https://prs.app/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><meta charset="utf-8"><title>PRS（試験用の空ページ）</title></head><body><h1>試験用の空ページ</h1><div class="v" id="LUK.2.1" data-usfm="LUK.2.1">${MARKER}</div></body></html>` }));
  await ctx.route('https://moreskosh.pages.dev/**', async (r) => {
    const u = new URL(r.request().url());
    reqs.push(`${r.request().method()} ${u.pathname}`);
    const m = u.pathname.match(/^\/bible_data\/nt\/([0-9A-Z]{3})\/(\d+)\.json$/);
    if (m && fail500 === `${m[1]}.${m[2]}`) return r.fulfill({ status: 500, body: 'error' });
    if (MOCK && m) return r.fulfill({ status: 200, contentType: 'application/json', body: fs.readFileSync(path.join(ROOT, 'public/bible_data/nt', m[1], `${m[2]}.json`)) });
    if (!m) return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><head><meta charset="utf-8"><title>moreskosh（試験用の空ページ）</title></head><body></body></html>' });
    const t0 = Date.now();
    const res = await r.fetch();
    const body = await res.body();
    timings.push({ path: u.pathname, ms: Date.now() - t0, bytes: body.length, status: res.status() });
    return r.fulfill({ response: res, body });
  });
  // 外部への通信の記録（ページ・拡張のどちらからでも）
  const external = [];
  ctx.on('request', (r) => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith('https://prs.app/')) external.push(`${r.method()} ${u}`); });

  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  sw.on('request', (r) => external.push(`${r.method()} ${r.url()}`));

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://prs.app/ja/bible/luk.2.jdb');
  const P = '#gva2-root .panel';
  const ttl = () => page.locator(`${P} .ttl`).textContent();
  /* タイトルは章データの到着前に切り替わるので、ブロックか、エラーの一文が出るまで待つ */
  const waitTitle = (t) => page.waitForFunction((t) => { const h = document.querySelector('#gva2-root'); const r = h && h.shadowRoot; const el = r && r.querySelector('.ttl'); return el && el.textContent === t && (r.querySelector('.blk') || r.querySelector('.msg.err')); }, t, { timeout: 15000 });
  const blocks = () => page.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk')].map((b) => ({
    v: Number(b.dataset.v), vh: b.querySelectorAll('.vh').length,
    rows: [...b.querySelectorAll('.row')].map((r) => (r.querySelector('.tag') || {}).textContent),
    words: [...b.querySelectorAll('.row-gk .w')].map((w) => w.textContent),
    text: (b.querySelector('.row-gk .gk') || {}).textContent,
  })));

  /* 1. パネルが開く・URL から同期 */
  await waitTitle('ルカ 2:1');
  await page.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
  const shell = await page.evaluate(() => {
    const h = document.querySelector('#gva2-root');
    const p = h.shadowRoot.querySelector('.panel');
    const r = p.getBoundingClientRect();
    return { shadow: !!h.shadowRoot, inLight: !!document.querySelector('.panel, .blk'), right: Math.round(window.innerWidth - r.right), top: Math.round(r.top), hidden: p.hidden };
  });
  check('パネルが Shadow DOM の中で開き、右上に出る（ページ側の DOM に UI を混ぜない）', shell.shadow && !shell.inLight && !shell.hidden && shell.right >= 8 && shell.right <= 24 && shell.top <= 24, JSON.stringify(shell));
  check('ページの URL（prs.app/ja/bible/luk.2.jdb）から箇所を読み、タイトルが「ルカ 2:1」', (await ttl()) === 'ルカ 2:1', await ttl());

  /* 2. LUK 2 のギリシャ語が節ブロック＋行で出る */
  const raw = local('LUK', 2);
  const want = {};
  for (const t of raw) (want[Number(t.verse)] = want[Number(t.verse)] || []).push(t);
  for (const v of Object.keys(want)) want[v].sort((a, b) => Number(a.tokenIndex) - Number(b.tokenIndex));
  const bl = await blocks();
  const vs = Object.keys(want).map(Number).sort((a, b) => a - b);
  const bad = bl.filter((b) => b.vh !== 1 || JSON.stringify(b.rows) !== '["ギリシャ語"]' || JSON.stringify(b.words) !== JSON.stringify(want[b.v].map((t) => t.text)));
  check(`LUK 2 の ${vs.length} 節が 1節＝1ブロックで並び、各ブロックに節番号1つと「ギリシャ語」の札つきの行が1本、語の並びが bible_data と一致`,
    JSON.stringify(bl.map((b) => b.v)) === JSON.stringify(vs) && !bad.length, `ブロック=${bl.length} 不一致=${bad.map((b) => b.v).join(',') || 'なし'}`);
  const v1text = want[1].map((t) => t.text + t.after).join(' ');
  check('句読点（after）は語の直後に付き、語の間は空白（2:1 の行の文字列が一致）', bl[0].text === v1text, bl[0].text.slice(0, 40));

  /* 3. 語タップで詳細1行 */
  const t7 = want[1][6];
  await page.locator(`${P} .blk[data-v="1"] .w[data-i="${Number(t7.tokenIndex)}"]`).click();
  const wd = await page.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return [...r.querySelectorAll('.wd')].map((d) => ({ text: d.textContent, v: d.dataset.v, keys: [...d.querySelectorAll('.wd-k')].map((k) => k.textContent), lines: d.getClientRects().length, h: Math.round(d.getBoundingClientRect().height) })); });
  check(`語（${t7.text}）をタップすると、その節に詳細1行だけ：グロス「${t7.japanese}」・レンマ ${t7.lemma}・語形 ${t7.morph}`,
    wd.length === 1 && wd[0].v === '1' && JSON.stringify(wd[0].keys) === '["グロス","レンマ","語形"]' && wd[0].text === `${t7.text}グロス${t7.japanese}レンマ${t7.lemma}語形${t7.morph}` && wd[0].h < 40, JSON.stringify(wd));
  const t2 = want[3][0];
  await page.locator(`${P} .blk[data-v="3"] .w[data-i="${Number(t2.tokenIndex)}"]`).click();
  const wd2 = await page.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.wd')].map((d) => d.dataset.v + ':' + d.dataset.i));
  await page.locator(`${P} .blk[data-v="3"] .w[data-i="${Number(t2.tokenIndex)}"]`).click();
  const wd3 = await page.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.wd').length);
  check('別の語を押すと詳細はそちらへ移り（常に1行）、同じ語をもう一度押すと閉じる', JSON.stringify(wd2) === JSON.stringify([`3:${Number(t2.tokenIndex)}`]) && wd3 === 0, JSON.stringify(wd2) + ' ' + wd3);
  await page.locator(`${P} .vh[data-v="4"]`).click();
  const sel = await page.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk.is-sel')].map((b) => b.dataset.v));
  check('節番号を押すと、その節のブロック全体が選ばれる（ハイライト）', JSON.stringify(sel) === '["4"]', JSON.stringify(sel));

  /* 4. ◀ ▶（章またぎ・書またぎ） */
  await page.locator(`${P} [data-act="next"]`).click(); await waitTitle('ルカ 2:2');
  const first2 = (await blocks())[0].v;
  const top2 = await page.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.bd').scrollTop);
  check('▶ で次の節へ。表示はその節から章末まで、先頭から見せる', first2 === 2 && top2 === 0, `${first2} scrollTop=${top2}`);
  await page.locator(`${P} [data-act="prev"]`).click(); await waitTitle('ルカ 2:1');
  await page.locator(`${P} [data-act="prev"]`).click(); await waitTitle('ルカ 1:80');
  check('◀ で章をまたいで前の章の最後の節（ルカ 1:80）へ', (await ttl()) === 'ルカ 1:80', await ttl());
  await page.locator(`${P} [data-act="next"]`).click(); await waitTitle('ルカ 2:1');

  /* 5. 箇所ピッカー */
  await page.locator(`${P} .ttl`).click();
  await page.locator(`${P} .p-book`).selectOption('ROM');
  await page.waitForFunction(() => { const r = document.querySelector('#gva2-root').shadowRoot; return r.querySelector('.p-ch').options.length === 16 && !r.querySelector('.p-v').disabled; }, null, { timeout: 15000 });
  await page.locator(`${P} .p-ch`).selectOption('8');
  await page.waitForFunction(() => { const r = document.querySelector('#gva2-root').shadowRoot; return !r.querySelector('.p-v').disabled && r.querySelector('.p-v').options.length > 30; }, null, { timeout: 15000 });
  const nv = await page.locator(`${P} .p-v option`).count();
  await page.locator(`${P} .p-v`).selectOption('28');
  await page.locator(`${P} [data-act="go"]`).click(); await waitTitle('ローマ 8:28');
  const rb = await blocks();
  const rom8 = new Set(local('ROM', 8).map((t) => Number(t.verse)));
  check('タイトルを押すと書・章・節のピッカー。ROM（16章）→ 8章（節の選択肢は章データの節数）→ 28節で移動し、28節から章末まで出る',
    nv === rom8.size && rb[0].v === 28 && rb[rb.length - 1].v === Math.max(...rom8) && (await page.locator(`${P} .pick`).isHidden()), `節の選択肢=${nv}/${rom8.size} 先頭=${rb[0].v} 末尾=${rb[rb.length - 1].v}`);
  await page.locator(`${P} .ttl`).click();
  await page.locator(`${P} .p-book`).selectOption('ROM');
  await page.waitForFunction(() => !document.querySelector('#gva2-root').shadowRoot.querySelector('.p-v').disabled, null, { timeout: 15000 });
  await page.locator(`${P} [data-act="go"]`).click(); await waitTitle('ローマ 1:1');
  await page.locator(`${P} [data-act="prev"]`).click(); await waitTitle('使徒 28:31');
  check('◀ で書をまたいで前の書の最後の節（ローマ 1:1 → 使徒 28:31）へ', (await ttl()) === '使徒 28:31', await ttl());
  await page.locator(`${P} [data-act="next"]`).click(); await waitTitle('ローマ 1:1');
  check('▶ で書をまたいで次の書の最初の節へ（使徒 28:31 → ローマ 1:1）', (await ttl()) === 'ローマ 1:1', '');

  /* 6. SPA の URL 書き換えに追従 */
  await page.evaluate(() => history.pushState(null, '', '/ja/bible/jhn.3.16.jdb'));
  await waitTitle('ヨハネ 3:16');
  check('ページが URL だけ書き換えても（pushState）箇所が追従する（ヨハネ 3:16）', (await blocks())[0].v === 16, '');

  /* 7. 取得失敗はエラー表示（空のパネルにしない） */
  fail500 = 'JHN.4';
  await page.evaluate(() => history.pushState(null, '', '/ja/bible/jhn.4.jdb'));
  await waitTitle('ヨハネ 4:1');
  await page.waitForFunction(() => !!document.querySelector('#gva2-root').shadowRoot.querySelector('.msg.err'), null, { timeout: 15000 });
  const er = await page.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { msg: r.querySelector('.msg.err').textContent, role: r.querySelector('.msg.err').getAttribute('role'), blk: r.querySelectorAll('.blk').length }; });
  check('取得に失敗した章はエラーの一文（HTTP 500）を出し、ブロックは出さない', er.blk === 0 && er.role === 'alert' && er.msg.includes('取得できませんでした') && er.msg.includes('HTTP 500'), JSON.stringify(er));
  fail500 = null;
  await page.evaluate(() => history.pushState(null, '', '/ja/bible/luk.2.jdb'));
  await waitTitle('ルカ 2:1');
  await page.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });

  /* 8. 折りたたみ・ドラッグ・閉じる・開閉（ツールバーアイコン相当）・記憶 */
  await page.locator(`${P} [data-act="collapse"]`).click();
  const col = await page.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { c: r.querySelector('.panel').classList.contains('is-collapsed'), bd: getComputedStyle(r.querySelector('.bd')).display }; });
  await page.locator(`${P} [data-act="collapse"]`).click();
  const before = await page.locator(P).boundingBox();
  const grip = await page.locator(`${P} .grip`).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2); await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 - 450, grip.y + grip.height / 2 + 300, { steps: 8 }); await page.mouse.up();
  const moved = await page.locator(P).boundingBox();
  await page.waitForTimeout(400);
  const stored = await sw.evaluate(() => chrome.storage.local.get('gva2_ui').then((g) => g.gva2_ui));
  check('折りたたむと本文が隠れ、ヘッダーの空き（掴みしろ）のドラッグで移動でき、下へ動かしても下端（/prep で開く・出典）は画面の中に残る', col.c && col.bd === 'none' && grip.width >= 24 && Math.abs(moved.x - (before.x - 450)) < 3 && moved.y > before.y && moved.y + moved.height <= 860, JSON.stringify([col, grip.width, before, moved]));
  check('位置と開閉状態を chrome.storage.local（gva2_ui）に記憶する', stored && Math.round(stored.left) === Math.round(moved.x) && Math.round(stored.top) === Math.round(moved.y) && stored.visible === true && stored.collapsed === false, JSON.stringify(stored));
  await page.locator(`${P} [data-act="close"]`).click();
  const closed = await page.locator(P).isHidden();
  await page.waitForTimeout(400);
  const st2 = await sw.evaluate(() => chrome.storage.local.get('gva2_ui').then((g) => g.gva2_ui.visible));
  await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await toggle(t); });
  await page.waitForTimeout(400);
  const reopened = await page.locator(P).isVisible();
  check('✕で閉じ（閉じた状態を記憶）、ツールバーアイコン／Alt+Shift+G と同じ開閉処理で再び開く', closed && st2 === false && reopened, `${closed} ${st2} ${reopened}`);
  const p2 = await ctx.newPage();
  await p2.goto('https://prs.app/ja/bible/luk.2.jdb');
  await p2.waitForFunction(() => { const h = document.querySelector('#gva2-root'); return h && h.shadowRoot.querySelectorAll('.blk').length > 0; }, null, { timeout: 15000 });
  const box2 = await p2.locator(P).boundingBox();
  check('別のタブで開いても、記憶した位置で出る', Math.abs(box2.x - moved.x) < 3 && Math.abs(box2.y - moved.y) < 3, JSON.stringify(box2));
  await p2.close();

  /* 9. 通信と権限 */
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  check('manifest：V3、権限は storage だけ、host_permissions は moreskosh.pages.dev だけ',
    manifest.manifest_version === 3 && JSON.stringify(manifest.permissions) === '["storage"]' && JSON.stringify(manifest.host_permissions) === '["https://moreskosh.pages.dev/*"]', '');
  const ext = [...new Set(external)];
  check('外部への通信は moreskosh.pages.dev/bible_data/nt への GET だけ', ext.length > 0 && ext.every((u) => /^GET https:\/\/moreskosh\.pages\.dev\/bible_data\/nt\/[0-9A-Z]{3}\/\d+\.json$/.test(u)), ext.join(' '));
  check('ページ側にエラーなし', !errors.length, errors.join(' | '));


  /* 10（#566）. 「/prep で開く」・出典・配布向けの文面・訳文を読み取らないこと */
  const footer = await page.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; const a = r.querySelector('.open-prep'); return { href: a.getAttribute('href'), target: a.target, rel: a.rel, text: a.textContent, credit: r.querySelector('.credit').textContent, inPanel: !!a.closest('.panel') }; });
  check('パネルに「/prep で開く」のリンクボタンがあり、表示中の箇所（ルカ 2:1）の /prep/compare?ref=LUK.2.1 を新しいタブ（noopener）で開く設定', footer.text === '/prep で開く' && footer.href === 'https://moreskosh.pages.dev/prep/compare?ref=LUK.2.1' && footer.target === '_blank' && /noopener/.test(footer.rel) && footer.inPanel, JSON.stringify(footer));
  await page.locator(`${P} [data-act="next"]`).click(); await waitTitle('ルカ 2:2');
  await page.locator(`${P} [data-act="next"]`).click(); await waitTitle('ルカ 2:3');
  const href3 = await page.locator(`${P} .open-prep`).getAttribute('href');
  const pagesBefore = new Set(ctx.pages());
  const [opened] = await Promise.all([ctx.waitForEvent('page', { timeout: 15000 }), page.locator(`${P} .open-prep`).click()]);
  await opened.waitForLoadState('domcontentloaded');
  const openedUrl = opened.url();
  check('箇所を動かすとリンクも追従し、押すと新しいタブでそのURL（ルカ 2:3）が開く。元のタブはそのまま', href3 === 'https://moreskosh.pages.dev/prep/compare?ref=LUK.2.3' && openedUrl === href3 && !pagesBefore.has(opened) && page.url().startsWith('https://prs.app/'), `${href3} → ${openedUrl}`);
  await opened.close();
  check('出典がパネルの末尾に出る（SBLGNT／MACULA Greek・© Biblica, Inc.・CC BY 4.0・docs/DATA_LICENSE.md）', ['SBL Greek New Testament (SBLGNT)', 'MACULA Greek Linguistic Datasets', '© Biblica, Inc.', 'docs/DATA_LICENSE.md'].every((k) => footer.credit.includes(k)) && (footer.credit.match(/CC BY 4\.0/g) || []).length === 2, footer.credit);
  const readme = fs.readFileSync(path.join(EXT, 'README.md'), 'utf8');
  check('README に出典・プライバシー（収集・送信しない／取得は公開データだけ）・訳文を読み取らない旨が書かれ、出典の文面はパネルと同じ要素',
    ['SBL Greek New Testament (SBLGNT)、CC BY 4.0', 'MACULA Greek Linguistic Datasets（© Biblica, Inc.）、CC BY 4.0', 'docs/DATA_LICENSE.md', '利用者のデータの収集・送信はしません', '公開データ', '訳文を読み取ることはしません'].every((k) => readme.includes(k)), '');
  check('manifest：配布向けの名前・説明（日本語、45字・132字以内、訳文を読み取らない旨）、権限は最小のまま、content_scripts は対象3サイト＋moreskosh',
    /[ぁ-んァ-ン一-龥]/.test(manifest.name) && manifest.name.length <= 45 && manifest.description.length <= 132 && manifest.description.includes('読み取らず')
    && JSON.stringify(manifest.permissions) === '["storage"]' && JSON.stringify(manifest.host_permissions) === '["https://moreskosh.pages.dev/*"]'
    && JSON.stringify(manifest.content_scripts.map((c) => c.matches)) === '[["*://prs.app/*","*://*.prs.app/*","*://*.bible.com/*","*://*.biblegateway.com/*","https://moreskosh.pages.dev/*"]]'
    && !manifest.background.persistent && !manifest.web_accessible_resources, `${manifest.name}（${manifest.name.length}字）／説明 ${manifest.description.length}字`);
  const png = (f) => { const b = fs.readFileSync(path.join(EXT, 'icons', f)); return b.slice(1, 4).toString() === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };
  check('アイコン 16・32・48・128 が manifest の指すとおり、その大きさで存在する', [16, 32, 48, 128].every((n) => { const d = png(`icon${n}.png`); return d && d[0] === n && d[1] === n && manifest.icons[n] === `icons/icon${n}.png`; }), '');
  /* 訳文を読み取らない：静的（ソース）と動的（目印の文字列） */
  const srcFiles = ['content.js', 'view.js', 'background.js', 'books.js'];
  const forbidden = /document\s*\.\s*(querySelector(All)?|getElementById|getElementsBy\w+|body|forms|links)\b|\.innerText\b|getSelection|MutationObserver|document\.documentElement\s*\.\s*(inner|outer|text)|XMLHttpRequest|sendBeacon|\bnew WebSocket\b/;
  const hits = [];
  for (const f of srcFiles) fs.readFileSync(path.join(EXT, f), 'utf8').split('\n').forEach((l, i) => { if (forbidden.test(l)) hits.push(`${f}:${i + 1}`); });
  const uses = fs.readFileSync(path.join(EXT, 'content.js'), 'utf8').match(/document\.[A-Za-z]+/g) || [];
  check('ソースにページ本文（DOM）の読み取りが無い：document の使用は createElement／documentElement.append／hidden だけ。querySelector は Shadow DOM の中だけ', !hits.length && uses.every((u) => ['document.createElement', 'document.documentElement', 'document.hidden'].includes(u)), `禁止パターン=${hits.join(',') || 'なし'} document 使用=${[...new Set(uses)].join(',')}`);
  const leaked = await page.evaluate(async (mk) => {
    const root = document.querySelector('#gva2-root').shadowRoot;
    return { panel: root.innerHTML.includes(mk) || root.textContent.includes(mk), pageHasIt: document.body.textContent.includes(mk) };
  }, MARKER);
  const store = await sw.evaluate(() => chrome.storage.local.get(null).then((g) => JSON.stringify(g)));
  check('ページに置いた本文（目印の文字列）は、パネル・chrome.storage・通信のどこにも出ない', leaked.pageHasIt && !leaked.panel && !store.includes(MARKER) && ![...external, ...reqs].some((u) => u.includes(encodeURIComponent(MARKER)) || u.includes(MARKER)), JSON.stringify(leaked));

  if (timings.length) {
    const luk = timings.filter((t) => t.path === '/bible_data/nt/LUK/2.json');
    console.log(`取得の実測（本番）：${timings.length} 回、LUK 2 = ${luk.map((t) => `${t.status} ${t.ms}ms ${t.bytes}B(展開後)`).join(', ')}`);
  }
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} PASS${MOCK ? '（MOCK）' : '（本番データ）'}`);
  await ctx.close();
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
