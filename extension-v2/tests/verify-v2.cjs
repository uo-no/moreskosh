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
 *   - （#567）パネルの表示名が新しい名前／右端に固定（ドック）してページ本体を左へ押し縮める・幅をドラッグで変える・切り替え・記憶／
 *             サイトとの節の同期（PRS・YouVersion・BibleGateway の節の識別子だけを使う：スクロール・クリック→パネル、パネル→サイトのスクロール）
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

/* #579. 形態デコーダの複製（extension-v2/morph-decoder.js）が、正準実装 public/assets/js/morph-decoder.js と完全に一致すること。
   複製は「冒頭の注記（└─ の行まで）＋元のファイルの全文」の形。注記を除いた残りをバイト単位で比べる。
   一致しなければ、ほかの試験を走らせずに全体を失敗にする（元の側が更新されたら、複製の追随が必須） */
const MD_ORIG = path.join(ROOT, 'public/assets/js/morph-decoder.js');
const MD_COPY = path.join(EXT, 'morph-decoder.js');
function morphCopyCheck() {
  const orig = fs.readFileSync(MD_ORIG);
  const copy = fs.readFileSync(MD_COPY);
  const text = copy.toString('utf8');
  const m = text.match(/^(?:\/\/[^\n]*\n)*?\/\/ └─[^\n]*\n/);
  const header = m ? m[0] : '';
  const body = copy.subarray(Buffer.byteLength(header, 'utf8'));
  const sha = (b) => require('crypto').createHash('sha256').update(b).digest('hex');
  return {
    identical: !!header && Buffer.compare(body, orig) === 0,
    headerOk: /public\/assets\/js\/morph-decoder\.js/.test(header) && /本人承認済みの例外的な複製/.test(header) && /変更は元の側/.test(header),
    origSha: sha(orig), bodySha: sha(body),
  };
}
{
  const mc = morphCopyCheck();
  check('（#579）複製 extension-v2/morph-decoder.js の、注記を除いた全文が public/assets/js/morph-decoder.js と完全に一致する（sha256 ' + mc.origSha.slice(0, 12) + '）', mc.identical, mc.identical ? '' : `元 ${mc.origSha} ／ 複製 ${mc.bodySha}`);
  check('（#579）複製の冒頭に、出所（元のファイルのパス）・本人承認済みの例外であること・変更は元の側でだけ行うことが書かれている', mc.headerOk, '');
  if (!mc.identical) { console.error('\n形態デコーダの複製が正準実装と一致しません。public/assets/js/morph-decoder.js の全文で extension-v2/morph-decoder.js の本体を置き換えてください。試験全体を失敗にします。'); process.exit(1); }
}

/* #579. 新約の全トークンで、拡張の形態の日本語展開が /prep の表示（morphLabelJa(token, decodeMorph(token))）と一致すること。
   拡張側：background と同じ pickChapter で章データを整え、複製の decodeMorph と view.js の morphJa で展開する。
   /prep 側：正準の public/assets/js/morph-decoder.js と public/app/compare/compare-data.js を、元の章データのトークンにそのまま使う */
{
  const vm = require('vm');
  const load = (file, sandbox) => { vm.createContext(sandbox); vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file }); return sandbox; };
  const extSb = load(MD_COPY, { window: {} });
  load(path.join(EXT, 'view.js'), extSb);
  const extDecode = extSb.window.decodeMorph;
  const V2 = extSb.GVA2View;
  const appDecode = load(MD_ORIG, { window: {} }).window.decodeMorph;
  const cdSb = { module: { exports: {} } };
  load(path.join(ROOT, 'public/app/compare/compare-data.js'), cdSb);
  const CD = cdSb.module.exports;
  const NT = path.join(ROOT, 'public/bible_data/nt');
  let n = 0, bad = 0, empty = 0; const ex = [];
  for (const b of fs.readdirSync(NT).sort()) for (const f of fs.readdirSync(path.join(NT, b))) {
    const raw = JSON.parse(fs.readFileSync(path.join(NT, b, f), 'utf8'));
    const ch = V2.pickChapter(raw);
    const byKey = new Map();
    for (const v of ch.verses) for (const t of ch.byVerse[v]) byKey.set(`${v}:${t.tokenIndex}`, t);
    for (const t of raw) {
      n++;
      const want = CD.morphLabelJa(t, appDecode(t));
      const got = V2.morphJa(byKey.get(`${Number(t.verse)}:${Number(t.tokenIndex)}`), extDecode);
      if (!got) empty++;
      if (got !== want) { bad++; if (ex.length < 10) ex.push(`${t.ref} ${t.morph} /prep「${want}」拡張「${got}」`); }
    }
  }
  check(`（#579）新約の全トークン（${n}語）で、拡張の形態の日本語展開が /prep の表示と一致する（食い違い ${bad}件）`, n > 130000 && bad === 0, bad ? ex.join(' | ') : `展開が空の語 ${empty}件（/prep でも空）`);
}

(async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gva2-'));
  const ctx = await chromium.launchPersistentContext(userDir, {
    channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  const reqs = [];
  const timings = [];
  let fail500 = null;     // この章の取得を 500 にする（失敗ケース）
  /* 節の同期の試験用ページ（#558 で確定した節の識別子の作りを真似た、背の高い52節のページ。本文は目印の文字列だけ） */
  const FIX = {
    prs: { url: 'https://prs.app/ja/bible/luk.2.jdb', body: (n) => `<div id="bible-body"><div class="--bible-content">${n}</div></div>`, verse: (v) => `<div class="v" id="LUK.2.${v}" style="height:300px"><span class="vn">${v}</span>${MARKER}${v}</div>`, sel: (v) => `div.v[id="LUK.2.${v}"]` },
    yv: { url: 'https://www.bible.com/bible/1819/LUK.2.JA1955', body: (n) => `<div data-usfm="LUK.2" class="ChapterContent_chapter__x">${n}</div>`, verse: (v) => (v === 7 ? '<span data-usfm="LUK.2.7+LUK.2.8" class="ChapterContent_verse__x" style="display:block;height:300px">' + MARKER + '7</span>' : v === 8 ? '' : `<span data-usfm="LUK.2.${v}" class="ChapterContent_verse__x" style="display:block;height:300px">${MARKER}${v}</span>`), sel: (v) => (v === 7 ? '[data-usfm="LUK.2.7+LUK.2.8"]' : `[data-usfm="LUK.2.${v}"]`) },
    bg: { url: 'https://www.biblegateway.com/passage/?search=Luke+2&version=JLB', body: (n) => `<div class="passage-text"><div class="std-text"><h3><span class="text Luke-2-20">見出し（節の位置には使わない）</span></h3>${n}</div></div>`, verse: (v) => `<p><span class="text Luke-2-${v}" style="display:block;height:300px"><sup class="versenum">${v}</sup>${MARKER}${v}</span></p>`, sel: (v) => `p > span.text.Luke-2-${v}` },
  };
  const fixHtml = (k) => { const f = FIX[k]; let n = ''; for (let v = 1; v <= 52; v++) n += f.verse(v); return `<!doctype html><html><head><meta charset="utf-8"><title>${k}（試験用ページ）</title></head><body style="margin:0"><header id="fixed-hd" style="position:fixed;top:0;left:0;right:0;height:36px;background:#eee;z-index:5">固定の見出し</header><main style="padding-top:40px">${f.body(n)}</main></body></html>`; };
  await ctx.route('https://prs.app/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixHtml('prs') }));
  await ctx.route('https://www.bible.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixHtml('yv') }));
  await ctx.route('https://www.biblegateway.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixHtml('bg') }));
  await ctx.route(/^https:\/\/moreskosh\.(com|pages\.dev)\/.*/, async (r) => {
    const u = new URL(r.request().url());
    reqs.push(`${r.request().method()} ${u.pathname}`);
    const m = u.pathname.match(/^\/bible_data\/nt\/([0-9A-Z]{3})\/(\d+)\.json$/);
    if (m && fail500 === `${m[1]}.${m[2]}`) return r.fulfill({ status: 500, body: 'error' });
    const ig = u.pathname.match(/^\/assets\/data\/igsd\/(strong-alias\.json|lemmas\/G\d+[a-z]?\.json)$/);
    if (MOCK && ig) { const f = path.join(ROOT, 'public/assets/data/igsd', ig[1]); return fs.existsSync(f) ? r.fulfill({ status: 200, contentType: 'application/json', body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: 'not found' }); }
    if (ig) { const res = await r.fetch(); return r.fulfill({ response: res }); }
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
  ctx.on('request', (r) => { const u = r.url(); if (/^https?:/.test(u) && !/^https:\/\/(prs\.app|www\.bible\.com|www\.biblegateway\.com)\//.test(u)) external.push(`${r.method()} ${u}`); });

  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  sw.on('request', (r) => external.push(`${r.method()} ${r.url()}`));

  /* #563 以来の確認は、フローティング表示で行う（ドックは #567 の確認で別に調べる） */
  await sw.evaluate(() => chrome.storage.sync.set({ gva2_ui: { dock: false } }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://prs.app/ja/bible/luk.2.jdb');
  const P = '#gva2-root .panel';
  /* #570：パネルは選択画面から始まるので、単独表示（読む画面）へ進めてから確かめる */
  const toRead = (pg) => pg.evaluate(() => { const b = document.querySelector('#gva2-root').shadowRoot.querySelector('[data-act="read"]'); if (b) b.click(); });
  const ttl = () => page.locator(`${P} .ttl`).textContent();
  /* タイトルは章データの到着前に切り替わるので、ブロックか、エラーの一文が出るまで待つ */
  const waitTitle = (t) => page.waitForFunction((t) => { const h = document.querySelector('#gva2-root'); const r = h && h.shadowRoot; const el = r && r.querySelector('.ttl'); return el && el.textContent === t && (r.querySelector('.blk') || r.querySelector('.msg.err')); }, t, { timeout: 15000 });
  const blocks = () => page.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk')].map((b) => ({
    v: Number(b.dataset.v), vh: b.querySelectorAll('.vh').length,
    rows: [...b.querySelectorAll('.row')].map((r) => r.className),
    tags: b.querySelectorAll('.tag').length,
    words: [...b.querySelectorAll('.row-gk .w')].map((w) => w.textContent),
    text: (b.querySelector('.row-gk .gk') || {}).textContent,
  })));

  /* 1. パネルが開く・URL から同期 */
  await waitTitle('ルカ 2:1');
  await page.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
  await toRead(page);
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
  const bad = bl.filter((b) => b.vh !== 1 || b.rows.length !== 1 || b.tags !== 0 || JSON.stringify(b.words) !== JSON.stringify(want[b.v].map((t) => t.text)));
  check(`LUK 2 の ${vs.length} 節が 1節＝1ブロックで並び、各ブロックに節番号1つと「ギリシャ語」の札つきの行が1本、語の並びが bible_data と一致`,
    JSON.stringify(bl.map((b) => b.v)) === JSON.stringify(vs) && !bad.length, `ブロック=${bl.length} 不一致=${bad.map((b) => b.v).join(',') || 'なし'}`);
  const v1text = want[1].map((t) => t.text + t.after).join(' ');
  const gk1 = await page.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk[data-v="1"] .row-gk .gk')].map((e) => { const c = e.cloneNode(true); c.querySelectorAll('.gl').forEach((g) => g.remove()); return c.textContent; })[0]);
  check('句読点（after）は語の直後に付き、語の間は空白（2:1 の行の文字列が一致。グロスを除く）', gk1.replace(/\s+/g, ' ').trim() === v1text, bl[0].text.slice(0, 40));

  /* 3. 語タップで詳細1行 */
  const t7 = want[1][6];
  // #579：期待値は /prep と同じ方法（正準の decodeMorph ＋ compare-data.js の morphLabelJa）で、元の章データのトークンから作る
  const t7MorphJa = (() => { const vm = require('vm'); const a = { window: {} }; vm.createContext(a); vm.runInContext(fs.readFileSync(MD_ORIG, 'utf8'), a); const c = { module: { exports: {} } }; vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/app/compare/compare-data.js'), 'utf8'), c); return c.module.exports.morphLabelJa(t7, a.window.decodeMorph(t7)); })();
  await page.locator(`${P} .blk[data-v="1"] .w[data-i="${Number(t7.tokenIndex)}"]`).click();
  const wd = await page.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return [...r.querySelectorAll('.wd')].map((d) => ({ text: d.textContent, v: d.dataset.v, keys: [...d.querySelectorAll('.wd-k')].map((k) => k.textContent), lines: d.getClientRects().length, h: Math.round(d.getBoundingClientRect().height) })); });
  check(`語（${t7.text}）をタップすると、その節に詳細1行だけ：グロス「${t7.japanese}」・レンマ ${t7.lemma}・形態「${t7MorphJa}」（#579）・語形 ${t7.morph}`,
    wd.length === 1 && wd[0].v === '1' && JSON.stringify(wd[0].keys) === '["グロス","レンマ","形態","語形"]' && wd[0].text === `${t7.text}グロス${t7.japanese}レンマ${t7.lemma}形態${t7MorphJa}語形${t7.morph}詳しく` && wd[0].h < 40, JSON.stringify(wd));
  /* 3b（#571）. 「詳しく」で、そのレンマの NTSDB の語義の一覧（辞書の一覧。この箇所の語義は示さない） */
  {
    const igsd = (st) => JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/igsd/lemmas', `${st}.json`), 'utf8'));
    const shadow = (fn, arg) => page.evaluate(fn, arg);
    const senseView = () => shadow(() => { const r = document.querySelector('#gva2-root').shadowRoot; const wd = r.querySelector('.wd'); if (!wd) return null; const b = wd.querySelector('[data-act="wd-more"]'); return { btn: b ? b.textContent : null, exp: b ? b.getAttribute('aria-expanded') : null, items: [...wd.querySelectorAll('.wm-list li')].map((li) => ({ label: (li.querySelector('b') || {}).textContent || '', def: (li.querySelector('.wm-def') || {}).textContent || '' })), head: (wd.querySelector('.wm-h') || {}).textContent || '', wm: !!wd.querySelector('.wm'), marked: wd.querySelectorAll('.wm-list .is-cur, .wm-list [aria-current], .wm-list strong').length }; });
    const waitList = () => page.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.wd .wm-list li').length > 0, null, { timeout: 15000 });
    check(`語の詳細1行に「詳しく」がある（${t7.text}・${t7.strong}）`, (await senseView()).btn === '詳しく', '');
    await page.locator(`${P} .wd [data-act="wd-more"]`).click();
    await waitList();
    await page.screenshot({ path: path.join(os.tmpdir(), 'gva2-senses.png') });
    const sv = await senseView();
    const ref1 = igsd(t7.strong).senses.map((x) => ({ label: x.label || '', def: x.def || '' }));
    check(`「詳しく」で ${t7.lemma}（${t7.strong}）の NTSDB の日本語の語義が、辞書の並び順どおり全件（${ref1.length}件）出る（見出し＋説明）`, JSON.stringify(sv.items) === JSON.stringify(ref1) && sv.exp === 'true' && sv.btn === '閉じる', JSON.stringify(sv.items).slice(0, 300));
    check('語義の一覧は「辞書の一覧で、この箇所での語義は選んでいない」と明示し、どれか1つを強調しない（断定しない）', /語義の一覧/.test(sv.head) && /この箇所での語義は選んでいません/.test(sv.head) && sv.marked === 0, sv.head);
    const vsrc = fs.readFileSync(path.join(EXT, 'view.js'), 'utf8') + fs.readFileSync(path.join(EXT, 'background.js'), 'utf8') + fs.readFileSync(path.join(EXT, 'content.js'), 'utf8');
    check('用例ごとの語義の割り当て（assignments）は読まない', !/\.assignments\b|\["assignments"\]/.test(vsrc), '');
    check('辞書は background 経由の GET で、押したレンマの1ファイルだけ取る（igsd/lemmas/G1831.json と別名表）', reqs.includes(`GET /assets/data/igsd/lemmas/${t7.strong}.json`) && reqs.filter((q) => q.startsWith('GET /assets/data/igsd/lemmas/')).length === 1, reqs.filter((q) => q.includes('igsd')).join(' '));
    await page.locator(`${P} .wd [data-act="wd-more"]`).click();
    const svc = await senseView();
    check('「閉じる」で1行表示に戻る', svc && !svc.wm && svc.btn === '詳しく', JSON.stringify(svc));
    // 別名の Strong（εἶπεν G2036 → 正規 G3004）は正規の番号で引く
    const tA = want[10].find((t) => t.strong === 'G2036');
    await page.locator(`${P} .blk[data-v="10"] .w[data-i="${Number(tA.tokenIndex)}"]`).click();
    await page.locator(`${P} .wd [data-act="wd-more"]`).click();
    await waitList();
    const sa = await senseView();
    check(`別名の Strong（${tA.text}・G2036）は strong-alias.json で正規の G3004 に直して引く`, JSON.stringify(sa.items) === JSON.stringify(igsd('G3004').senses.map((x) => ({ label: x.label || '', def: x.def || '' }))) && reqs.includes('GET /assets/data/igsd/lemmas/G3004.json') && !reqs.includes('GET /assets/data/igsd/lemmas/G2036.json'), `${sa.items.length}件`);
    // 辞書に無いレンマ（冠詞 ταῖς G3588）：エラーで止まらず、静かに1行表示へ戻る
    const tN = want[1].find((t) => t.strong === 'G3588');
    const errBefore = errors.length;
    await page.locator(`${P} .blk[data-v="1"] .w[data-i="${Number(tN.tokenIndex)}"]`).click();
    await page.locator(`${P} .wd [data-act="wd-more"]`).click();
    await page.waitForFunction(() => { const wd = document.querySelector('#gva2-root').shadowRoot.querySelector('.wd'); return wd && !wd.querySelector('[data-act="wd-more"]'); }, null, { timeout: 15000 });
    const sn = await senseView();
    const msg = await page.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; const m = r.querySelector('.msg, .err, [role="alert"]'); return m && !m.hidden ? m.textContent : ''; });
    check('辞書に無いレンマ（ταῖς・G3588）：エラーを出さずに1行表示へ戻り、その語では「詳しく」を出さない', sn && !sn.wm && sn.btn === null && !msg && errors.length === errBefore && reqs.includes('GET /assets/data/igsd/lemmas/G3588.json'), JSON.stringify({ sn, msg }));
    await page.locator(`${P} .blk[data-v="1"] .w[data-i="${Number(tN.tokenIndex)}"]`).click(); // 閉じる
    await page.locator(`${P} .blk[data-v="1"] .w[data-i="${Number(tN.tokenIndex)}"]`).click(); // 開き直す
    const sn2 = await senseView();
    check('辞書に無いと分かった語は、開き直しても「詳しく」を出さない（取得し直さない）', sn2 && sn2.btn === null && reqs.filter((q) => q === 'GET /assets/data/igsd/lemmas/G3588.json').length === 1, JSON.stringify(sn2));
    await page.locator(`${P} .blk[data-v="1"] .w[data-i="${Number(tN.tokenIndex)}"]`).click(); // 閉じる
  }
  const t2 = want[3][0];
  await page.locator(`${P} .blk[data-v="3"] .w[data-i="${Number(t2.tokenIndex)}"]`).click();
  const wd2 = await page.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.wd')].map((d) => d.dataset.v + ':' + d.dataset.i));
  await page.locator(`${P} .blk[data-v="3"] .w[data-i="${Number(t2.tokenIndex)}"]`).click();
  const wd3 = await page.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.wd').length);
  check('別の語を押すと詳細はそちらへ移り（常に1行）、同じ語をもう一度押すと閉じる', JSON.stringify(wd2) === JSON.stringify([`3:${Number(t2.tokenIndex)}`]) && wd3 === 0, JSON.stringify(wd2) + ' ' + wd3);
  await page.locator(`${P} .vh[data-v="4"]`).click();
  const sel = await page.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk.is-sel')].map((b) => b.dataset.v));
  check('節番号を押すと、その節のブロック全体が選ばれる（ハイライト）。タイトルもその節になる', JSON.stringify(sel) === '["4"]' && (await ttl()) === 'ルカ 2:4', JSON.stringify(sel) + (await ttl()));
  await page.locator(`${P} .vh[data-v="1"]`).click();

  /* 4. ◀ ▶（章またぎ・書またぎ） */
  await page.locator(`${P} [data-act="next"]`).click(); await waitTitle('ルカ 2:2');
  const pos2 = await page.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; const bd = r.querySelector('.bd'); const b = r.querySelector('.blk.is-sel'); return { first: Number(r.querySelector('.blk').dataset.v), sel: b && Number(b.dataset.v), gap: Math.round(b.getBoundingClientRect().top - bd.getBoundingClientRect().top) }; });
  check('▶ で次の節へ。表示は章全体のまま、選んだ節（2節）がハイライトされ、パネルの上端に来る', pos2.first === 1 && pos2.sel === 2 && Math.abs(pos2.gap) <= 8, JSON.stringify(pos2));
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
  check('タイトルを押すと書・章・節のピッカー。ROM（16章）→ 8章（節の選択肢は章データの節数）→ 28節で移動し、章全体のうち28節が選ばれる',
    nv === rom8.size && rb[0].v === 1 && rb[rb.length - 1].v === Math.max(...rom8) && (await page.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.blk.is-sel').dataset.v)) === '28' && (await page.locator(`${P} .pick`).isHidden()), `節の選択肢=${nv}/${rom8.size} 先頭=${rb[0].v} 末尾=${rb[rb.length - 1].v}`);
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
  check('ページが URL だけ書き換えても（pushState）箇所が追従する（ヨハネ 3:16 が選ばれる）', (await page.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.blk.is-sel').dataset.v)) === '16', '');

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
  await toRead(page);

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
  const stored = await sw.evaluate(() => chrome.storage.sync.get('gva2_ui').then((g) => g.gva2_ui));
  check('折りたたむと本文が隠れ、ヘッダーの空き（掴みしろ）のドラッグで移動でき、下へ動かしても下端（/prep で開く・出典）は画面の中に残る', col.c && col.bd === 'none' && grip.width >= 24 && Math.abs(moved.x - (before.x - 450)) < 3 && moved.y > before.y && moved.y + moved.height <= 860, JSON.stringify([col, grip.width, before, moved]));
  check('位置と開閉状態を chrome.storage.sync（gva2_ui）に記憶する（#569）', stored && Math.round(stored.left) === Math.round(moved.x) && Math.round(stored.top) === Math.round(moved.y) && stored.visible === true && stored.collapsed === false, JSON.stringify(stored));
  await page.locator(`${P} [data-act="close"]`).click();
  const closed = await page.locator(P).isHidden();
  await page.waitForTimeout(400);
  const st2 = await sw.evaluate(() => chrome.storage.sync.get('gva2_ui').then((g) => g.gva2_ui.visible));
  await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await toggle(t); });
  await page.waitForTimeout(400);
  const reopened = await page.locator(P).isVisible();
  check('✕で閉じ（閉じた状態を記憶）、ツールバーアイコン／Alt+Shift+G と同じ開閉処理で再び開く', closed && st2 === false && reopened, `${closed} ${st2} ${reopened}`);
  await toRead(page); // 開き直すと選択画面から始まる（#570）
  const p2 = await ctx.newPage();
  await p2.goto('https://prs.app/ja/bible/luk.2.jdb');
  await p2.waitForFunction(() => { const h = document.querySelector('#gva2-root'); return h && h.shadowRoot.querySelectorAll('.blk').length > 0; }, null, { timeout: 15000 });
  await toRead(p2);
  const box2 = await p2.locator(P).boundingBox();
  check('別のタブで開いても、記憶した位置で出る', Math.abs(box2.x - moved.x) < 3 && Math.abs(box2.y - moved.y) < 3, JSON.stringify(box2));
  await p2.close();

  /* 9. 通信と権限 */
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  check('manifest：V3、権限は storage と identity・identity.email（#564 の有効化の判定）だけ、host_permissions は moreskosh.com と moreskosh.pages.dev（旧）だけ',
    manifest.manifest_version === 3 && JSON.stringify(manifest.permissions) === '["storage","identity","identity.email"]' && JSON.stringify(manifest.host_permissions) === '["https://moreskosh.com/*","https://moreskosh.pages.dev/*"]', '');
  const ext = [...new Set(external)];
  check('外部への通信は moreskosh.pages.dev の bible_data/nt（章）と assets/data/igsd（辞書・#571）への GET だけ', ext.length > 0 && ext.every((u) => /^GET https:\/\/moreskosh\.com\/(bible_data\/nt\/[0-9A-Z]{3}\/\d+\.json|assets\/data\/igsd\/(strong-alias\.json|lemmas\/G\d+[a-z]?\.json))$/.test(u)), ext.join(' '));
  check('ページ側にエラーなし', !errors.length, errors.join(' | '));


  /* 10（#566）. 「/prep で開く」・出典・配布向けの文面・訳文を読み取らないこと */
  const footer = await page.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; const a = r.querySelector('.open-prep'); return { href: a.getAttribute('href'), target: a.target, rel: a.rel, text: a.textContent, credit: r.querySelector('.credit').textContent, inPanel: !!a.closest('.panel') }; });
  check('パネルに「/prep で開く」のリンクボタンがあり、表示中の箇所（ルカ 2:1）の /prep/compare?ref=LUK.2.1 を新しいタブ（noopener）で開く設定', footer.text === '/prep で開く' && footer.href === 'https://moreskosh.com/prep/compare?ref=LUK.2.1' && footer.target === '_blank' && /noopener/.test(footer.rel) && footer.inPanel, JSON.stringify(footer));
  await page.locator(`${P} [data-act="next"]`).click(); await waitTitle('ルカ 2:2');
  await page.locator(`${P} [data-act="next"]`).click(); await waitTitle('ルカ 2:3');
  const href3 = await page.locator(`${P} .open-prep`).getAttribute('href');
  const pagesBefore = new Set(ctx.pages());
  const [opened] = await Promise.all([ctx.waitForEvent('page', { timeout: 15000 }), page.locator(`${P} .open-prep`).click()]);
  await opened.waitForLoadState('domcontentloaded');
  const openedUrl = opened.url();
  check('箇所を動かすとリンクも追従し、押すと新しいタブでそのURL（ルカ 2:3）が開く。元のタブはそのまま', href3 === 'https://moreskosh.com/prep/compare?ref=LUK.2.3' && openedUrl === href3 && !pagesBefore.has(opened) && page.url().startsWith('https://prs.app/'), `${href3} → ${openedUrl}`);
  await opened.close();
  check('出典がパネルの末尾に出る（SBLGNT／MACULA Greek・© Biblica, Inc.・CC BY 4.0・docs/DATA_LICENSE.md）', ['SBL Greek New Testament (SBLGNT)', 'MACULA Greek Linguistic Datasets', '© Biblica, Inc.', 'docs/DATA_LICENSE.md'].every((k) => footer.credit.includes(k)) && (footer.credit.match(/CC BY 4\.0/g) || []).length === 2, footer.credit);
  const readme = fs.readFileSync(path.join(EXT, 'README.md'), 'utf8');
  check('README に出典・プライバシー（収集・送信しない／取得は公開データだけ）・訳文を読み取らない旨が書かれ、出典の文面はパネルと同じ要素',
    ['SBL Greek New Testament (SBLGNT)、CC BY 4.0', 'MACULA Greek Linguistic Datasets（© Biblica, Inc.）、CC BY 4.0', 'docs/DATA_LICENSE.md', '利用者のデータの収集・送信はしません', '公開データ', '訳文を読み取ることはしません'].every((k) => readme.includes(k)), '');
  check('manifest：配布向けの名前・説明（日本語、45字・132字以内、訳文を読み取らない旨）、権限は最小のまま、content_scripts は対象3サイト＋moreskosh（＋#565 の橋渡しはプレビューの /prep だけ）',
    /[ぁ-んァ-ン一-龥]/.test(manifest.name) && manifest.name.length <= 45 && manifest.description.length <= 132 && manifest.description.includes('収集・送信しません')
    && JSON.stringify(manifest.permissions) === '["storage","identity","identity.email"]' && JSON.stringify(manifest.host_permissions) === '["https://moreskosh.com/*","https://moreskosh.pages.dev/*"]'
    && JSON.stringify(manifest.content_scripts.map((c) => c.matches)) === '[["*://prs.app/*","*://*.prs.app/*","*://*.bible.com/*","*://*.biblegateway.com/*","https://moreskosh.com/*","https://moreskosh.pages.dev/*"],["https://*.moreskosh.pages.dev/prep/*"]]'
    && JSON.stringify(manifest.content_scripts[1].exclude_matches) === '["https://moreskosh.pages.dev/*"]' && manifest.content_scripts[1].js.join() === 'books.js,importer.js,transfer.js,store.js,bridge.js'
    && !manifest.background.persistent && !manifest.web_accessible_resources, `${manifest.name}（${manifest.name.length}字）／説明 ${manifest.description.length}字`);
  const png = (f) => { const b = fs.readFileSync(path.join(EXT, 'icons', f)); return b.slice(1, 4).toString() === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };
  check('アイコン 16・32・48・128 が manifest の指すとおり、その大きさで存在する', [16, 32, 48, 128].every((n) => { const d = png(`icon${n}.png`); return d && d[0] === n && d[1] === n && manifest.icons[n] === `icons/icon${n}.png`; }), '');
  /* 訳文を読み取らない：静的（ソース）と動的（目印の文字列）。ページに触れる処理は site.js に集めてあり、その読み取りは節の識別子と位置だけ */
  const src = (f) => fs.readFileSync(path.join(EXT, f), 'utf8');
  const textApis = /\.(textContent|innerText|innerHTML|outerHTML|nodeValue)\b|characterData|getSelection|XMLHttpRequest|sendBeacon|new WebSocket|\bfetch\s*\(/;
  const siteHits = src('site.js').split('\n').map((l, i) => (textApis.test(l.replace(/\/\/.*$/, '')) ? `site.js:${i + 1}` : null)).filter(Boolean);
  const pageSel = [...src('site.js').matchAll(/document\s*\.\s*querySelector(?:All)?\(([^)]*)\)/g)].map((m) => m[1]);
  const allowedSel = ['"span.text"', '`div.v[id^="${book}.${chapter}."]`', '`[data-usfm^="${book}.${chapter}."]`'];
  const contentDoc = [...new Set(src('content.js').match(/document\.[A-Za-z]+/g) || [])];
  const otherHits = [];
  for (const f of ['content.js', 'view.js', 'background.js', 'books.js', 'transfer.js', 'bridge.js']) src(f).split('\n').forEach((l, i) => { if (/document\s*\.\s*(querySelector(All)?|getElementById|getElementsBy\w+|body|forms|links)\b|\.innerText\b|getSelection|MutationObserver|XMLHttpRequest|sendBeacon/.test(l)) otherHits.push(`${f}:${i + 1}`); });
  const siteDocEls = [...new Set(src('site.js').match(/\.(?:getAttribute|id|classList|closest)\b/g) || [])];
  check('ソースにページ本文の読み取りが無い：ページに触れるのは site.js だけで、そこにはテキスト取得の API が無く、ページから引く要素は節の識別子（id／data-usfm／class）の3種類のセレクタだけ。content.js は document に触れない',
    !siteHits.length && JSON.stringify(pageSel) === JSON.stringify(['"span.text"', '`div.v[id^="${book}.${chapter}."]`', '`[data-usfm^="${book}.${chapter}."]`']) && !otherHits.length
    && contentDoc.every((u) => ['document.createElement', 'document.documentElement', 'document.hidden', 'document.addEventListener', 'document.removeEventListener'].includes(u)),
    `site.js のテキスト API=${siteHits.join(',') || 'なし'} セレクタ=${pageSel.length}種 他のファイルの DOM 読み取り=${otherHits.join(',') || 'なし'} content.js の document=${contentDoc.join(',')}`);
  const leaked = await page.evaluate(async (mk) => {
    const root = document.querySelector('#gva2-root').shadowRoot;
    return { panel: root.innerHTML.includes(mk) || root.textContent.includes(mk), pageHasIt: document.body.textContent.includes(mk) };
  }, MARKER);
  const store = await sw.evaluate(() => chrome.storage.local.get(null).then((g) => JSON.stringify(g)));
  check('ページに置いた本文（目印の文字列）は、パネル・chrome.storage・通信のどこにも出ない', leaked.pageHasIt && !leaked.panel && !store.includes(MARKER) && ![...external, ...reqs].some((u) => u.includes(encodeURIComponent(MARKER)) || u.includes(MARKER)), JSON.stringify(leaked));


  /* 11（#567）. 表示名・節の同期（3サイト）・右端に固定（ドック） */
  const names = await page.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.panel').getAttribute('aria-label'));
  const oldName = ['content.js', 'view.js', 'background.js', 'books.js', 'site.js', 'README.md', 'manifest.json'].filter((f) => /訳文比較/.test(fs.readFileSync(path.join(EXT, f), 'utf8')));
  check('パネルの表示名が新しい名前（manifest と同じ「moreskosh ギリシャ語並列パネル」）にそろい、旧名「訳文比較」はどこにも残っていない', names === manifest.name && names === 'moreskosh ギリシャ語並列パネル' && !oldName.length, `${names} 旧名の残り=${oldName.join(',') || 'なし'}`);

  const openFix = async (k, ui) => {
    await sw.evaluate((u) => chrome.storage.sync.set({ gva2_ui: u }), ui);
    const pg = await ctx.newPage();
    pg.errs = [];
    pg.on('pageerror', (e) => pg.errs.push(e.message));
    await pg.goto(FIX[k].url);
    await pg.waitForFunction(() => { const h = document.querySelector('#gva2-root'); return h && h.shadowRoot.querySelectorAll('.blk').length > 0; }, null, { timeout: 20000 });
    await toRead(pg);
    return pg;
  };
  const title = (pg) => pg.locator(`${P} .ttl`).textContent();
  const waitT = (pg, t) => pg.waitForFunction((t) => { const h = document.querySelector('#gva2-root'); return h && h.shadowRoot.querySelector('.ttl').textContent === t; }, t, { timeout: 5000 });
  for (const [k, label, dock] of [['prs', 'PRS', true], ['yv', 'YouVersion', false], ['bg', 'BibleGateway', true]]) {
    const pg = await openFix(k, { dock });
    const sel = FIX[k].sel;
    const topOf = (v) => pg.evaluate((q) => document.querySelector(q).getBoundingClientRect().top, sel(v));
    const scrollTo = (v, y) => pg.evaluate(([q, y]) => { const el = document.querySelector(q); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - y); }, [sel(v), y]);
    const t0 = await title(pg);
    await scrollTo(20, 100); await waitT(pg, 'ルカ 2:20');
    const t1 = await title(pg);
    const gap = await pg.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; const bd = r.querySelector('.bd'); const b = r.querySelector('.blk.is-sel'); return { v: b.dataset.v, gap: Math.round(b.getBoundingClientRect().top - bd.getBoundingClientRect().top) }; });
    await scrollTo(7, 100); await waitT(pg, 'ルカ 2:7');
    await scrollTo(30, 100); await waitT(pg, 'ルカ 2:30');
    await pg.locator(sel(31)).click({ position: { x: 30, y: 30 } }); await waitT(pg, 'ルカ 2:31');
    check(`${label}（${dock ? 'ドック' : 'フローティング'}）サイト→パネル：読み込み時は 2:1、スクロールで読んでいる節（20・7・30）に追従し、パネルの中でその節が上端に来る。節（31）をクリックすると、そこへ移る${k === 'yv' ? '。「LUK.2.7+LUK.2.8」の節は7として読む' : ''}${k === 'bg' ? '。見出しの中の同じ class は節の位置に使わない' : ''}`,
      t0 === 'ルカ 2:1' && t1 === 'ルカ 2:20' && gap.v === '20' && Math.abs(gap.gap) <= 8 && (await title(pg)) === 'ルカ 2:31', `${t0} → ${t1} gap=${JSON.stringify(gap)}`);
    await pg.locator(`${P} .vh[data-v="40"]`).click();
    await pg.waitForTimeout(150);
    const top40 = await topOf(40);
    await pg.waitForTimeout(1300);
    check(`${label} パネル→サイト：パネルの節番号（40）を選ぶと、サイトがその節へスクロールして上端に来る。その後サイト側のスクロール検知で節が動き直さない`, Math.abs(top40) <= 2 && (await title(pg)) === 'ルカ 2:40', `top=${top40} ${await title(pg)}`);
    await pg.locator(`${P} [data-act="next"]`).click(); await waitT(pg, 'ルカ 2:41');
    await pg.waitForTimeout(150);
    const top41 = await topOf(41);
    check(`${label} ▶ でも、サイトが次の節（41）へスクロールする`, Math.abs(top41) <= 2, `top=${top41}`);
    /* 同期を切る */
    await pg.locator(`${P} [data-act="sync"]`).click();
    const off = await pg.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelector('[data-act="sync"]').getAttribute('aria-pressed'));
    await scrollTo(5, 100); await pg.waitForTimeout(600);
    const stay = await title(pg);
    const y0 = await pg.evaluate(() => window.scrollY);
    await pg.locator(`${P} .vh[data-v="45"]`).click(); await pg.waitForTimeout(300);
    const y1 = await pg.evaluate(() => window.scrollY);
    check(`${label} 同期ボタンを切ると、サイトを動かしてもパネルは動かず、パネルで節を選んでもサイトはスクロールしない（選んだ節はパネルの中で変わる）`, off === 'false' && stay === 'ルカ 2:41' && y0 === y1 && (await title(pg)) === 'ルカ 2:45', `${off} ${stay} ${y0}→${y1} ${await title(pg)}`);
    check(`${label} ページ側にエラーなし`, !pg.errs.length, pg.errs.join(' | '));
    await pg.close();
  }
  /* moreskosh のページでは節の同期は無い（同期ボタンを出さない） */
  {
    await sw.evaluate(() => chrome.storage.sync.set({ gva2_ui: { dock: false } }));
    const pg = await ctx.newPage();
    await pg.goto('https://moreskosh.pages.dev/LUK/2/4');
    await pg.waitForFunction(() => { const h = document.querySelector('#gva2-root'); return h && h.shadowRoot.querySelectorAll('.blk').length > 0; }, null, { timeout: 20000 });
    await toRead(pg);
    const hid = await pg.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelector('[data-act="sync"]').hidden);
    check('moreskosh のページ（/LUK/2/4）では箇所は読むが、節の同期のボタンは出さない', hid && (await title(pg)) === 'ルカ 2:4', `${hid} ${await title(pg)}`);
    await pg.close();
  }


  /* ドック：右端に固定してページを左へ押し縮める。既定はドック。幅はドラッグ、切り替え、記憶 */
  {
    await sw.evaluate(() => chrome.storage.sync.remove('gva2_ui'));
    const pg = await ctx.newPage();
    pg.errs = [];
    pg.on('pageerror', (e) => pg.errs.push(e.message));
    await pg.goto(FIX.prs.url);
    await pg.waitForFunction(() => { const h = document.querySelector('#gva2-root'); return h && h.shadowRoot.querySelectorAll('.blk').length > 0; }, null, { timeout: 20000 });
    await toRead(pg);
    await pg.waitForTimeout(900);
    const dockState = () => pg.evaluate(() => {
      const p = document.querySelector('#gva2-root').shadowRoot.querySelector('.panel');
      const r = p.getBoundingClientRect();
      const hd = document.getElementById('fixed-hd').getBoundingClientRect();
      const main = document.querySelector('#bible-body').getBoundingClientRect();
      return { docked: p.classList.contains('docked'), left: Math.round(r.left), right: Math.round(window.innerWidth - r.right), top: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width), vh: window.innerHeight, vw: window.innerWidth,
        marginRight: document.documentElement.style.marginRight, mainRight: Math.round(main.right), hdRight: Math.round(hd.right), hdInline: document.getElementById('fixed-hd').style.cssText, collapseHidden: p.querySelector('[data-act="collapse"]').hidden };
    });
    const d0 = await dockState();
    check('既定はドック表示：パネルが右端に全高で固定され、ページ本体が左へ押し縮められ（本文の右端がパネルの左端まで）、本文を覆わない', d0.docked && d0.right === 0 && d0.top === 0 && d0.h === d0.vh && d0.w === 420 && d0.marginRight.startsWith('420px') && d0.mainRight <= d0.left + 1 && d0.collapseHidden, JSON.stringify(d0));
    check('ページの固定要素（position:fixed の見出し）もパネルの左端までに寄る', d0.hdRight <= d0.left + 1, `見出しの右端=${d0.hdRight} パネルの左端=${d0.left}`);
    /* 幅をドラッグで変える */
    const dragTo = async (x) => { const b = await pg.locator(`${P}`).boundingBox(); await pg.mouse.move(b.x + 1, 300); await pg.mouse.down(); await pg.mouse.move(x, 300, { steps: 6 }); await pg.mouse.up(); await pg.waitForTimeout(500); };
    await dragTo(1280 - 560);
    const d1 = await dockState();
    const st1 = await sw.evaluate(() => chrome.storage.sync.get('gva2_ui').then((g) => g.gva2_ui));
    check('左端のつまみをドラッグすると幅が変わり（560px）、ページの押し縮めも追従し、幅を記憶する', Math.abs(d1.w - 560) <= 3 && d1.marginRight.startsWith(`${d1.w}px`) && d1.mainRight <= d1.left + 1 && d1.hdRight <= d1.left + 1 && st1.dockWidth === d1.w && st1.dock === true, JSON.stringify([d1.w, d1.marginRight, st1]));
    await dragTo(1280 - 2000); const dMax = await dockState();
    await dragTo(1280 - 10); const dMin = await dockState();
    check('幅の範囲は 280px〜画面の7割（896px）', dMax.w === Math.floor(1280 * 0.7) && dMin.w === 280, `最大=${dMax.w} 最小=${dMin.w}`);
    await dragTo(1280 - 480);
    /* 切り替え */
    await pg.locator(`${P} [data-act="dock"]`).click(); await pg.waitForTimeout(300);
    const f0 = await dockState();
    const stF = await sw.evaluate(() => chrome.storage.sync.get('gva2_ui').then((g) => g.gva2_ui));
    check('フローティングへ切り替えると、パネルは浮かび、ページ本体と固定要素は元に戻り（余白も style も残らない）、折りたたみボタンが出る。状態を記憶する', !f0.docked && f0.marginRight === '' && !/max-width|right: 4/.test(f0.hdInline) && /right: 0px/.test(f0.hdInline) && !f0.collapseHidden && f0.mainRight >= f0.vw - 2 && stF.dock === false, JSON.stringify([f0, stF]));
    await pg.locator(`${P} [data-act="dock"]`).click(); await pg.waitForTimeout(500);
    const d2 = await dockState();
    check('ドックへ戻すと、記憶した幅（480px）で右端に固定され、ページがまた押し縮められる', d2.docked && Math.abs(d2.w - 480) <= 3 && d2.marginRight.startsWith(`${d2.w}px`) && d2.hdRight <= d2.left + 1, JSON.stringify(d2));
    /* 再読み込み・別タブで復元 */
    await pg.reload();
    await pg.waitForFunction(() => { const h = document.querySelector('#gva2-root'); return h && h.shadowRoot.querySelectorAll('.blk').length > 0; }, null, { timeout: 20000 });
    await toRead(pg);
    await pg.waitForTimeout(700);
    const d3 = await dockState();
    const pg2 = await ctx.newPage(); await pg2.goto(FIX.prs.url);
    await pg2.waitForFunction(() => { const h = document.querySelector('#gva2-root'); return h && h.shadowRoot.querySelectorAll('.blk').length > 0; }, null, { timeout: 20000 });
    await toRead(pg2);
    const w2 = await pg2.evaluate(() => Math.round(document.querySelector('#gva2-root').shadowRoot.querySelector('.panel').getBoundingClientRect().width));
    await pg2.close();
    check('再読み込みでも、別のタブでも、ドック表示と幅（480px）が復元される', d3.docked && Math.abs(d3.w - 480) <= 3 && Math.abs(w2 - 480) <= 3, `${d3.docked} ${d3.w} ${w2}`);
    /* 閉じるとページは元に戻る */
    await pg.locator(`${P} [data-act="close"]`).click(); await pg.waitForTimeout(300);
    const cl = await pg.evaluate(() => ({ m: document.documentElement.style.marginRight, mw: document.documentElement.style.maxWidth, hd: document.getElementById('fixed-hd').style.cssText }));
    check('✕で閉じると、ページの余白・幅の指定は元に戻る', cl.m === '' && cl.mw === '' && !/max-width/.test(cl.hd), JSON.stringify(cl));
    check('ドックの確認でページ側にエラーなし', !pg.errs.length, pg.errs.join(' | '));
    await pg.close();
  }

  /* 12（#570）. 選択画面（hub）と bible.com の比較への行き先 */
  {
    const R2 = '#gva2-root';
    const openHub = async (k, ui) => {
      await sw.evaluate((u) => chrome.storage.sync.set({ gva2_ui: u }), ui);
      const pg = await ctx.newPage();
      pg.errs = [];
      pg.on('pageerror', (e) => pg.errs.push(e.message));
      await pg.goto(FIX[k].url);
      await pg.waitForFunction(() => { const h = document.querySelector('#gva2-root'); return h && h.shadowRoot.querySelector('.hub-ref') && h.shadowRoot.querySelector('.hub-ref').textContent; }, null, { timeout: 20000 });
      return pg;
    };
    const vis = (pg, sel) => pg.evaluate((q) => { const el = document.querySelector('#gva2-root').shadowRoot.querySelector(q); if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }, sel);
    const hrefs = (pg) => pg.evaluate(() => Object.fromEntries([...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.hub [data-link]')].map((a) => [a.dataset.link, a.getAttribute('href')])));
    const BCV = 'https://www.bible.com/ja/bible/compare/LUK.2.1';
    const BCP = 'https://www.bible.com/ja/bible/1820/LUK.2.' + encodeURIComponent('口語訳') + '?parallel=1819';

    const yv = await openHub('yv', { dock: false, visible: true, ref: { book: 'JHN', chapter: 3, verse: 16 } });
    const h1 = await yv.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { ref: r.querySelector('.hub-ref').textContent, title: r.querySelector('.ttl').textContent, pick: !r.querySelector('.pick').hidden, buttons: [...r.querySelectorAll('.hub .dest')].map((e) => e.firstChild.textContent.trim()).filter((t) => !/^(タブを揃える|メニュー・広告を隠す)/.test(t)) }; });
    check('パネルを開くと、まず選択画面が出る（読む画面の本文は隠れている）。箇所はページの URL から自動で入り（ルカ 2:1）、箇所の選択も出ている', h1.ref === 'ルカ 2:1' && h1.title === 'ルカ 2:1' && h1.pick && (await vis(yv, '.hub')) && !(await vis(yv, '.bd')), JSON.stringify(h1));
    check('bible.com の選択画面に、行き先が4つ（単独表示・1節で比較・章を並べて比較・/prep で開く）', JSON.stringify(h1.buttons) === JSON.stringify(['単独表示', '1節で比較', '章を並べて比較', '/prep で開く']), JSON.stringify(h1.buttons));
    const l1 = await hrefs(yv);
    check('1節で比較／章を並べて比較／/prep のリンクの URL（bible.com の実物で確認した形）', l1.verse === BCV && l1.par === BCP && l1.prep === 'https://moreskosh.com/prep/compare?ref=LUK.2.1', JSON.stringify(l1));
    const tgt = await yv.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.hub [data-link]')].map((a) => a.target + ':' + a.rel));
    check('（#582）「1節で比較」「章を並べて比較」のリンクは新しいタブを指定しない（target なし）。「/prep で開く」だけが従来どおり新しいタブ（noopener）', tgt.length === 3 && tgt.filter((t) => t.startsWith('_blank:')).length === 1 && tgt.filter((t) => t.startsWith('_blank:'))[0].includes('noopener'), tgt.join(' '));
    const ctSrc582 = fs.readFileSync(path.join(EXT, 'content.js'), 'utf8');
    check('（#582）新しいタブを開く window.open は「/prep へ送る」の1か所だけ（行き先の実行には使わない）。bible.com 行き先のリンクに target="_blank" が無い', (ctSrc582.match(/window\.open\(/g) || []).length === 1 && /async function sendToPrep[\s\S]*?window\.open\(/.test(ctSrc582) && !/data-link="(verse|par)"[^>]*target=/.test(ctSrc582), '');
    /* 実際に押して、今のタブが書き換わり、タブが増えない（元のタブ yv は後続の確認に使うので、同じ状態の別タブで押す） */
    const nav582 = async (open, selOf, want, label, view) => {
      const sp = await openHub('yv', { dock: false, visible: true, ref: { book: 'JHN', chapter: 3, verse: 16 } });
      if (view === 'read') { await sp.locator(`${R2} .hub [data-act="read"]`).click(); await sp.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 }); }
      const before = ctx.pages().length;
      await Promise.all([sp.waitForURL(want, { timeout: 15000 }).catch(() => null), sp.locator(selOf).click()]);
      await sp.waitForTimeout(500);
      check(label, sp.url() === want && ctx.pages().length === before, `${sp.url()} pages ${before}→${ctx.pages().length}`);
      await sp.close();
    };
    await nav582(null, `${R2} .hub [data-link="verse"]`, BCV, '（#582）選択画面の「1節で比較」を押すと、今のタブがそのURLに移り、新しいタブは増えない');
    await nav582(null, `${R2} .hub [data-link="par"]`, BCP, '（#582）選択画面の「章を並べて比較」を押すと、今のタブが並行表示のURLに移り、新しいタブは増えない');
    /* 訳の組の選択：変えるとリンクが追従し、組は記憶される */
    await yv.locator(`${R2} .par-a`).selectOption('1819'); await yv.locator(`${R2} .par-b`).selectOption('83');
    await yv.waitForTimeout(500);
    const l2 = (await hrefs(yv)).par;
    const stored = await sw.evaluate(async () => (await chrome.storage.sync.get('gva2_ui')).gva2_ui.par);
    check('訳の組（新共同訳と リビングバイブル）を選ぶと「章を並べて比較」のURLが追従し、組が保存される', l2 === 'https://www.bible.com/ja/bible/1819/LUK.2.' + encodeURIComponent('新共同訳') + '?parallel=83' && stored.a === 1819 && stored.b === 83, `${l2} ${JSON.stringify(stored)}`);
    await yv.locator(`${R2} .par-b`).selectOption('1819');
    const same = await yv.evaluate(() => { const a = document.querySelector('#gva2-root').shadowRoot.querySelector('.hub [data-link="par"]'); return { href: a.getAttribute('href'), dis: a.getAttribute('aria-disabled') }; });
    check('左右が同じ訳のときは、並行表示のリンクを無効にする', same.href === null && same.dis === 'true', JSON.stringify(same));
    await yv.locator(`${R2} .par-a`).selectOption('4869'); await yv.locator(`${R2} .par-b`).selectOption('1819');
    const l3 = (await hrefs(yv)).par;
    const opts = await yv.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.par-a option')].map((o) => o.value + ':' + o.textContent));
    check('並行表示の候補に新改訳第3版（4869）があり、4869 を左・新共同訳を右にしたURLができる', opts.includes('4869:新改訳第3版') && l3 === 'https://www.bible.com/ja/bible/4869/LUK.2.' + encodeURIComponent('新改訳第3版') + '?parallel=1819', `${opts.join(' ')} ${l3}`);
    await yv.locator(`${R2} .par-a`).selectOption('1820'); await yv.locator(`${R2} .par-b`).selectOption('1819');
    /* 単独表示へ → 戻る → 各画面の行き先 */
    await yv.locator(`${R2} .hub [data-act="read"]`).click();
    await yv.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
    const rd = await yv.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { navs: [...r.querySelectorAll('.nav > *')].map((e) => e.textContent.trim()).filter((t) => !/^(タブを揃える|メニュー・広告を隠す)/.test(t)), verse: r.querySelector('.nav [data-link="verse"]').getAttribute('href'), par: r.querySelector('.nav [data-link="par"]').getAttribute('href') }; });
    check('単独表示（ギリシャ語）が1回の操作で開き、その中に「← 選択」「1節で比較」「章を並べて比較」が常にある', (await vis(yv, '.bd')) && !(await vis(yv, '.hub')) && JSON.stringify(rd.navs) === JSON.stringify(['← 選択', '1節で比較', '章を並べて比較']) && rd.verse === BCV && rd.par === BCP, JSON.stringify(rd));
    await yv.locator(`${R2} [data-act="next"]`).click();
    await yv.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.ttl').textContent === 'ルカ 2:2', null, { timeout: 5000 });
    const rd2 = await yv.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.nav [data-link="verse"]').getAttribute('href'));
    check('節を動かすと、読む画面の「1節で比較」も新しい節（ルカ 2:2）に追従する', rd2 === 'https://www.bible.com/ja/bible/compare/LUK.2.2', rd2);
    await nav582(null, `${R2} .nav [data-link="par"]`, BCP, '（#582）読む画面（単独表示）の「章を並べて比較」も、今のタブを並行表示のURLに書き換え、新しいタブは増えない', 'read');
    await nav582(null, `${R2} .nav [data-link="verse"]`, BCV, '（#582）読む画面（単独表示）の「1節で比較」も、今のタブを比較のURLに書き換え、新しいタブは増えない', 'read');
    check('（#582）「単独表示」はパネル内の切り替えで、タブを開かない（リンクではなくボタン）', await yv.evaluate(() => { const b = document.querySelector('#gva2-root').shadowRoot.querySelector('.hub [data-act="read"]'); return b.tagName === 'BUTTON' && !b.href; }), '');
    await yv.locator(`${R2} .nav [data-act="hub"]`).click();
    check('「← 選択」で選択画面に戻る（1回の操作）', (await vis(yv, '.hub')) && !(await vis(yv, '.bd')) && (await yv.locator(`${R2} .hub-ref`).textContent()) === 'ルカ 2:2', '');
    /* 読む画面で閉じても、開き直すと選択画面から */
    await yv.locator(`${R2} .hub [data-act="read"]`).click();
    await yv.locator(`${R2} [data-act="close"]`).click();
    await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await toggle(t); });
    await yv.waitForFunction(() => { const h = document.querySelector('#gva2-root'); return h && !h.shadowRoot.querySelector('.panel').hidden; }, null, { timeout: 10000 });
    check('読む画面で閉じても、開き直すと選択画面から始まる', (await vis(yv, '.hub')) && !(await vis(yv, '.bd')), '');
    check('選択画面でもページの URL から自動読み込みした箇所で、箇所の選択（移動）が使える', await (async () => {
      await yv.locator(`${R2} .p-book`).selectOption('ROM'); await yv.locator(`${R2} .p-ch`).selectOption('8');
      await yv.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.p-v').options.length > 20, null, { timeout: 15000 });
      await yv.locator(`${R2} .p-v`).selectOption('28'); await yv.locator(`${R2} [data-act="go"]`).click();
      await yv.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.hub-ref').textContent === 'ローマ 8:28', null, { timeout: 10000 });
      return (await hrefs(yv)).verse === 'https://www.bible.com/ja/bible/compare/ROM.8.28' && (await vis(yv, '.hub'));
    })(), '');
    check('選択画面の確認でページ側にエラーなし', !yv.errs.length, yv.errs.join(' | '));
    await yv.close();

    /* bible.com 以外（PRS・BibleGateway）では、比較の行き先は出ない */
    for (const k of ['prs', 'bg']) {
      const pg = await openHub(k, { dock: false, visible: true });
      const o = await pg.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { dests: [...r.querySelectorAll('.hub .dest')].map((e) => e.firstChild.textContent.trim()).filter((t) => !/^(タブを揃える|メニュー・広告を隠す)/.test(t)), links: r.querySelectorAll('[data-link="verse"],[data-link="par"]').length, par: !!r.querySelector('.par') }; });
      check(`bible.com 以外（${k === 'prs' ? 'PRS' : 'BibleGateway'}）では「1節で比較」「章を並べて比較」が出ない（単独表示と /prep だけ）`, JSON.stringify(o.dests) === JSON.stringify(['単独表示', '/prep で開く']) && o.links === 0 && !o.par, JSON.stringify(o));
      await pg.close();
    }
    /* #568 項目4・5：書く場所はメモ欄だけ（「自分の訳文」の専用欄は外す）／ギリシャ語の行に見出しを付けない */
    await sw.evaluate(async () => { await chrome.storage.local.remove(['gva2_memo', 'gva2_mine']); const a = await chrome.storage.sync.get(null); await chrome.storage.sync.remove(Object.keys(a).filter((k) => k.startsWith('gva2m|'))); });
    const np = await openHub('prs', { dock: false, visible: true });
    const probe = async () => np.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { mine: r.querySelectorAll('.mine, .mine-t, #gva2-mine-t').length, textareas: r.querySelectorAll('textarea').length, memo: r.querySelectorAll('.memo-t').length, label: /自分の訳文/.test(r.querySelector('.panel').textContent) }; });
    const pb = await probe();
    check('「自分の訳文」の専用欄が無い（選択画面）：入力欄はメモ欄1つだけ', pb.mine === 0 && pb.textareas === 1 && pb.memo === 1 && !pb.label, JSON.stringify(pb));
    await np.locator(`${R2} .hub [data-act="read"]`).click();
    await np.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
    const pb2 = await probe();
    const tg = await np.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { tags: r.querySelectorAll('.tag').length, rows: r.querySelectorAll('.blk .row').length, blks: r.querySelectorAll('.blk').length, label: [...r.querySelectorAll('.blk')].some((b) => b.textContent.includes('ギリシャ語')) }; });
    check('単独表示でも専用欄が無く、ギリシャ語の行に「ギリシャ語」の見出し（タグ）が無い（全 ' + tg.blks + ' ブロック。行はギリシャ語の1本だけ）', pb2.mine === 0 && pb2.textareas === 1 && tg.tags === 0 && tg.rows === tg.blks && !tg.label, JSON.stringify({ pb2, tg }));
    await np.locator(`${R2} .memo-t`).fill('メモだけに書く');
    await np.waitForTimeout(900);
    const keys = await sw.evaluate(async () => [...Object.keys(await chrome.storage.sync.get(null)), ...Object.keys(await chrome.storage.local.get(null))]);
    check('書いた内容はメモ（sync の gva2m|…）にだけ保存され、gva2_mine は作られない', keys.some((k) => k.startsWith('gva2m|')) && !keys.includes('gva2_mine'), keys.join());
    const srcC = fs.readFileSync(path.join(EXT, 'content.js'), 'utf8') + fs.readFileSync(path.join(EXT, 'view.js'), 'utf8');
    check('ソースに gva2_mine の保存・「自分の訳文」の欄・ギリシャ語の見出しの処理が残っていない', !/gva2_mine|MINE_KEY|writeMine|自分の訳文|class="tag">ギリシャ語/.test(srcC), '');
    check('確認でページ側にエラーなし', !np.errs.length, np.errs.join(' | '));
    await np.close();

    /* 13（#568）. 対応表示（インターリニア）・メモ（表示方法×訳の組ごと）・書き出し */
    await sw.evaluate(async () => { await chrome.storage.local.remove(['gva2_memo', 'gva2_mine']); const a = await chrome.storage.sync.get(null); await chrome.storage.sync.remove(Object.keys(a).filter((k) => k.startsWith('gva2m|'))); });
    const gp = await openHub('prs', { dock: true, dockWidth: 420, visible: true });
    await gp.locator(`${R2} .hub [data-act="read"]`).click();
    await gp.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
    const wantTok = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bible_data/nt/LUK/2.json'), 'utf8')).filter((t) => Number(t.verse) === 1).sort((a, b) => Number(a.tokenIndex) - Number(b.tokenIndex));
    const glossNow = () => gp.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { iw: r.querySelectorAll('.blk[data-v="1"] .iw').length, gl: [...r.querySelectorAll('.blk[data-v="1"] .iw .gl')].map((e) => e.textContent), w: r.querySelectorAll('.blk[data-v="1"] .w').length, pressed: r.querySelector('[data-act="gloss"]').getAttribute('aria-pressed') }; });
    const g1 = await glossNow();
    check('対応表示：既定で ON。2:1 の各語（' + wantTok.length + '語）の下に、bible_data の日本語グロスがそのまま添わる', g1.iw === wantTok.length && JSON.stringify(g1.gl) === JSON.stringify(wantTok.map((t) => t.japanese || '')) && g1.pressed === 'true', `語=${g1.iw}/${wantTok.length} 一致=${JSON.stringify(g1.gl) === JSON.stringify(wantTok.map((t) => t.japanese || ''))}`);
    await gp.locator(`${R2} .blk[data-v="1"] .w`).first().click();
    const wd = await gp.evaluate(() => !!document.querySelector('#gva2-root').shadowRoot.querySelector('.wd'));
    check('対応表示のままでも、語タップの詳細1行（グロス・レンマ・形態）は今までどおり出る', wd, '');
    /* 幅を変えても崩れない */
    const widths = {};
    for (const w of [280, 420, 700]) {
      await sw.evaluate((w) => chrome.storage.sync.set({ gva2_ui: { dock: true, dockWidth: w, visible: true } }), w);
      await gp.reload();
      await gp.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
      await gp.locator(`${R2} .hub [data-act="read"]`).click();
      await gp.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
      widths[w] = await gp.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; const bd = r.querySelector('.bd'); const bb = bd.getBoundingClientRect(); const over = [...r.querySelectorAll('.blk .iw')].filter((e) => { const b = e.getBoundingClientRect(); return b.right > bb.right + 1 || b.left < bb.left - 1; }).length; return { panel: Math.round(r.querySelector('.panel').getBoundingClientRect().width), scrollW: bd.scrollWidth, clientW: bd.clientWidth, over, hdOver: r.querySelector('.hd').scrollWidth > r.querySelector('.hd').clientWidth + 1 }; });
      await gp.screenshot({ path: path.join(os.tmpdir(), `gva2-gloss-${w}.png`) });
    }
    check('パネルの幅を 280／420／700px に変えても、対応表示が横にはみ出さず（折り返す）、ヘッダーも収まる', Object.values(widths).every((x) => x.over === 0 && x.scrollW <= x.clientW + 1 && !x.hdOver), JSON.stringify(widths));
    /* ON/OFF */
    await gp.locator(`${R2} [data-act="gloss"]`).click();
    const g2 = await glossNow();
    check('対応表示を OFF にすると、ギリシャ語だけの表示に戻る（グロスの行が無くなり、語の数は同じ）', g2.iw === 0 && g2.w === wantTok.length && g2.pressed === 'false', JSON.stringify(g2));
    await gp.waitForTimeout(500);
    await gp.reload();
    await gp.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
    await gp.locator(`${R2} .hub [data-act="read"]`).click();
    await gp.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
    check('ON/OFF は記憶される（再読み込み後も OFF のまま）。もう一度押すと ON に戻る', (await glossNow()).iw === 0 && (await (async () => { await gp.locator(`${R2} [data-act="gloss"]`).click(); return (await glossNow()).iw === wantTok.length; })()), '');

    /* メモ：対応表示 ON ・ prs:jdb の組み合わせ（ルカ 2:1） */
    const MM = `${R2} .memo-t`;
    const memoSt = () => sw.evaluate(async () => { const sy = await chrome.storage.sync.get(null); const lo = await chrome.storage.local.get(null); const m = {}; for (const k of Object.keys(sy)) if (k.startsWith('gva2m|')) m[k.slice(6)] = sy[k]; return { gva2_memo: m, gva2_mine: lo.gva2_mine, localMemo: lo.gva2_memo }; });
    check('メモ欄に、表示中の箇所と「表示方法・訳の組」が出る', (await gp.locator(`${R2} .memo-ref`).textContent()) === 'ルカ 2:1' && (await gp.locator(`${R2} .memo-combo`).textContent()) === '対応表示・PRS jdb', await gp.locator(`${R2} .memo-combo`).textContent());
    await gp.locator(MM).fill('1節のメモ（対応表示）');
    await gp.waitForTimeout(900);
    const stM = await memoSt();
    check('メモは chrome.storage.sync に1件＝1項目（gva2m|キー）で保存（#569）。キー「LUK.2.1|gloss|prs:jdb」（箇所＋表示方法＋訳の組）・値は本人の文章だけで保存。自分の訳文（gva2_mine）とは別', stM.gva2_memo && Object.keys(stM.gva2_memo).join() === 'LUK.2.1|gloss|prs:jdb' && stM.gva2_memo['LUK.2.1|gloss|prs:jdb'] === '1節のメモ（対応表示）' && !stM.gva2_mine, JSON.stringify(stM.gva2_memo));
    const mark = await gp.evaluate(() => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk.has-memo')].map((b) => b.dataset.v));
    check('メモのある節（2:1）にだけ目印が付く', mark.join() === '1', mark.join());
    /* 別の組み合わせ：ギリシャ語のみに切り替えるとメモは空。別のメモとして開ける */
    await gp.locator(`${R2} [data-act="gloss"]`).click();
    const other = await gp.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { v: r.querySelector('.memo-t').value, combo: r.querySelector('.memo-combo').textContent, chips: [...r.querySelectorAll('[data-act="memo-open"]')].map((e) => e.textContent) }; });
    check('表示方法を替えると、その組み合わせのメモ欄は空になり、同じ節の別の組み合わせのメモが「別のメモ」に並ぶ', other.v === '' && other.combo === 'ギリシャ語のみ・PRS jdb' && other.chips.join() === '対応表示・PRS jdb', JSON.stringify(other));
    await gp.locator(MM).fill('1節のメモ（ギリシャ語のみ）');
    await gp.waitForTimeout(900);
    await gp.locator(`${R2} [data-act="memo-open"]`).click();
    const opened = await gp.evaluate(() => { const r = document.querySelector('#gva2-root').shadowRoot; return { v: r.querySelector('.memo-t').value, combo: r.querySelector('.memo-combo').textContent, back: !!r.querySelector('[data-act="memo-back"]') }; });
    check('「別のメモ」を押すと、その組み合わせのメモ（対応表示）が見え、戻るボタンが出る', opened.v === '1節のメモ（対応表示）' && opened.combo === '対応表示・PRS jdb' && opened.back, JSON.stringify(opened));
    await gp.locator(`${R2} [data-act="memo-back"]`).click();
    check('戻ると、今の組み合わせ（ギリシャ語のみ）のメモに戻る', (await gp.locator(MM).inputValue()) === '1節のメモ（ギリシャ語のみ）', '');
    await gp.locator(`${R2} [data-act="gloss"]`).click(); // 対応表示 ON に戻す
    check('表示方法を戻すと、対応表示のメモがそのまま出る（再表示での復元）', (await gp.locator(MM).inputValue()) === '1節のメモ（対応表示）', '');
    /* 再読み込みで復元（節の目印も） */
    await gp.waitForTimeout(500);
    await gp.reload();
    await gp.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
    await gp.locator(`${R2} .hub [data-act="read"]`).click();
    await gp.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
    check('再読み込みしてもメモが復元され、目印も出る', (await gp.locator(MM).inputValue()) === '1節のメモ（対応表示）' && (await gp.locator(`${R2} .blk.has-memo`).count()) === 1, '');
    /* 節を動かすとメモも同期して替わる */
    await gp.locator(`${R2} [data-act="next"]`).click();
    await gp.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.ttl').textContent === 'ルカ 2:2', null, { timeout: 5000 });
    check('節を動かすと、メモ欄もその節（2:2：空）に替わる', (await gp.locator(MM).inputValue()) === '' && (await gp.locator(`${R2} .memo-ref`).textContent()) === 'ルカ 2:2', '');
    await gp.locator(MM).fill('2節のメモ');
    await gp.waitForTimeout(900);
    /* 書き出し */
    const [dl] = await Promise.all([gp.waitForEvent('download', { timeout: 10000 }), gp.locator(`${R2} [data-act="memo-dl"]`).click()]);
    const dlText = fs.readFileSync(await dl.path(), 'utf8');
    check('メモの書き出し（ファイル）：箇所順に、箇所・表示方法・訳の組つきで全メモが入る', /^moreskosh メモ（\d{4}-\d\d-\d\d）3件/.test(dlText) && /moreskosh-memo-\d{4}-\d\d-\d\d\.txt$/.test(dl.suggestedFilename()) && dlText.indexOf('ルカによる福音書 2:1　［表示：ギリシャ語のみ／訳：PRS jdb］\n1節のメモ（ギリシャ語のみ）') > 0 && dlText.indexOf('ルカによる福音書 2:1　［表示：対応表示／訳：PRS jdb］\n1節のメモ（対応表示）') > 0 && dlText.includes('ルカによる福音書 2:2　［表示：対応表示／訳：PRS jdb］\n2節のメモ'), dlText);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://prs.app' }).catch(() => {});
    await gp.locator(`${R2} [data-act="memo-copy"]`).click();
    await gp.waitForTimeout(400);
    const copied = await gp.evaluate(() => navigator.clipboard.readText().catch(() => null));
    const cst = await gp.locator(`${R2} .memo-st`).textContent();
    check('メモの書き出し（コピー）：クリップボードにファイルと同じ内容が入る', cst.includes('3件をコピー') && (copied === null || copied === dlText.replace(/（\d{4}-\d\d-\d\d）/, (m) => m)), `${cst} ${copied === null ? '（読み取り不可）' : ''}`);
    /* 訳の組：bible.com のページでは yv:1819 が入る。送信なし */
    const yvp = await openHub('yv', { dock: false, visible: true });
    await yvp.locator(`${R2} .hub [data-act="read"]`).click();
    const yc = await yvp.locator(`${R2} .memo-combo`).textContent();
    check('訳の組は URL から読む（bible.com の /bible/1819/ → 「bible.com 1819」。ギリシャ語のみ・対応表示の別は表示方法で決まる）', yc.endsWith('bible.com 1819'), yc);
    await yvp.close();
    const leakM = [...external, ...reqs].filter((u) => u.includes('1節のメモ') || u.includes(encodeURIComponent('1節のメモ')));
    check('メモの内容は、通信のどこにも出ない', leakM.length === 0, leakM.join(' '));
    check('対応表示・メモの確認でページ側にエラーなし', !gp.errs.length, gp.errs.join(' | '));
    await gp.close();

    /* 14（#572）. タブを揃える・URL の組み立て・「自分の訳文」データの掃除 */
    {
      const vm = require('vm');
      const g = { URL, console }; vm.createContext(g); g.globalThis = g;
      vm.runInContext(fs.readFileSync(path.join(EXT, 'books.js'), 'utf8'), g);
      const B = g.GVA2Ref;
      const T = (u, r) => B.buildPageUrl(u, r);
      const JHN = { book: 'JHN', chapter: 3, verse: 16 };
      const enc = encodeURIComponent('新共同訳');
      const cases = [
        ['bible.com（節まで・版名と言語の部分を保つ）', T('https://www.bible.com/ja/bible/1819/LUK.2.7.新共同訳', JHN), `https://www.bible.com/ja/bible/1819/JHN.3.16.${enc}`],
        ['bible.com（章だけの URL でも節まで入る。版・並行表示 parallel は保つ）', T('https://www.bible.com/bible/1819/LUK.2.JA1955?parallel=1820', { book: '1CO', chapter: 13, verse: 4 }), 'https://www.bible.com/bible/1819/1CO.13.4.JA1955?parallel=1820'],
        ['bible.com（比較ページ）', T('https://www.bible.com/ja/bible/compare/LUK.2.7', { book: 'ROM', chapter: 8, verse: 28 }), 'https://www.bible.com/ja/bible/compare/ROM.8.28'],
        ['PRS（章単位・小文字の書名・版を保つ）', T('https://prs.app/ja/bible/luk.2.jdb', { book: '1CO', chapter: 13, verse: 4 }), 'https://prs.app/ja/bible/1co.13.jdb'],
        ['BibleGateway（章単位・版 version を保つ）', T('https://www.biblegateway.com/passage/?search=Luke+2&version=JLB', { book: '1CO', chapter: 13, verse: 4 }), 'https://www.biblegateway.com/passage/?search=1+Corinthians+13&version=JLB'],
        ['箇所を持たないページ（bible.com の版一覧）には作らない', T('https://www.bible.com/ja/versions', JHN), null],
        ['対応外のサイトには作らない', T('https://example.com/bible/luk.2.jdb', JHN), null],
        ['範囲外の箇所は作らない', T('https://prs.app/ja/bible/luk.2.jdb', { book: 'LUK', chapter: 99, verse: 1 }), null],
      ];
      for (const [name, got, want] of cases) check(`URL の組み立て：${name}`, got === want, `${got}`);
      check('URL の組み立て：新約27巻すべてが BibleGateway・PRS・bible.com の形で作れ、書名の取り違えが無い', B.BOOK_ORDER.every((b) => { const bg = T('https://www.biblegateway.com/passage/?search=Luke+2&version=NIV', { book: b, chapter: 1, verse: 1 }); const pr = T('https://prs.app/ja/bible/luk.2.jdb', { book: b, chapter: 1, verse: 1 }); const yv = T('https://www.bible.com/bible/1819/LUK.2.JA1955', { book: b, chapter: 1, verse: 1 }); return bg && pr && yv && B.parsePageUrl(pr).book === b && B.parsePageUrl(yv).book === b && B.parsePageUrl(bg).book === b; }), '');

      /* 実際の複数タブ：PRS（操作する側）・bible.com・BibleGateway・対応外のタブ */
      await sw.evaluate(() => chrome.storage.local.set({ gva2_mine: { 'LUK.2.3': '廃止した欄のデータ' }, gva2_memo: { 'LUK.2.3|gloss|-': '観察メモ' } }));
      await sw.evaluate(() => cleanupRetired());
      await new Promise((r) => setTimeout(r, 300));
      const after = await sw.evaluate(async () => await chrome.storage.local.get(['gva2_mine', 'gva2_memo']));
      check('掃除：gva2_mine（廃止した「自分の訳文」）は削除され、gva2_memo（観察メモ）はそのまま残る', after.gva2_mine === undefined && after.gva2_memo && after.gva2_memo['LUK.2.3|gloss|-'] === '観察メモ', JSON.stringify(after));
      const bgSrc = fs.readFileSync(path.join(EXT, 'background.js'), 'utf8');
      check('掃除は拡張の起動時（onStartup／onInstalled）に走り、消すのは gva2_mine だけ', /onStartup\.addListener\(cleanupRetired\)/.test(bgSrc) && /onInstalled\.addListener\(cleanupRetired\)/.test(bgSrc) && (bgSrc.match(/storage\.local\.remove\(([^)]*)\)/g) || []).join() === 'storage.local.remove("gva2_mine")', '');
      await sw.evaluate(() => chrome.storage.local.remove('gva2_memo'));

      await sw.evaluate(() => chrome.storage.sync.set({ gva2_ui: { dock: false, visible: true, ref: { book: 'LUK', chapter: 2, verse: 1 } } }));
      const mk2 = async (url) => { const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message)); await pg.goto(url); await pg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 }); return pg; };
      const origin = await mk2('https://prs.app/ja/bible/luk.2.jdb');
      const tYv = await mk2('https://www.bible.com/bible/1819/LUK.2.JA1955');
      const tBg = await mk2('https://www.biblegateway.com/passage/?search=Luke+2&version=JLB');
      const tVer = await mk2('https://www.bible.com/ja/versions');
      const tMk = await mk2('https://moreskosh.pages.dev/LUK/2');
      const al = await origin.evaluate(() => ({ pressed: document.querySelector('#gva2-root').shadowRoot.querySelector('.hub [data-act="align"]').getAttribute('aria-pressed'), txt: document.querySelector('#gva2-root').shadowRoot.querySelector('.hub [data-act="align"]').textContent }));
      check('「タブを揃える」は既定で OFF（選択画面にスイッチがある）', al.pressed === 'false' && /OFF/.test(al.txt), JSON.stringify(al));
      await origin.locator(`${R2} .hub [data-act="read"]`).click();
      await origin.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
      await origin.locator(`${R2} [data-act="next"]`).click();
      await origin.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.ttl').textContent === 'ルカ 2:2', null, { timeout: 5000 });
      await origin.waitForTimeout(1500);
      check('OFF の間は、パネルで箇所を変えても他のタブは動かない', tYv.url() === 'https://www.bible.com/bible/1819/LUK.2.JA1955' && tBg.url().includes('search=Luke+2'), `${tYv.url()} ${tBg.url()}`);
      /* （#583）OFF：サイト側で移っても他のタブは動かず、「移動」を押したときだけ揃う */
      const BGL2 = 'https://www.biblegateway.com/passage/?search=Luke+2&version=JLB';
      await tBg.goto('https://www.biblegateway.com/passage/?search=Luke+3&version=JLB', { referer: BGL2 });
      await tBg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
      await origin.waitForTimeout(2000);
      check('（#583）OFF：BibleGateway のタブでサイト内のリンクから次の章（ルカ3）へ移っても、他のタブ（bible.com・PRS）は動かない', tYv.url() === 'https://www.bible.com/bible/1819/LUK.2.JA1955' && origin.url() === 'https://prs.app/ja/bible/luk.2.jdb', `${tYv.url()} ${origin.url()}`);
      await tBg.goto(BGL2); // 元の章へ戻す（リンク元なし＝サイト内の移動ではない）
      await tBg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
      await origin.locator(`${R2} .nav [data-act="hub"]`).click();
      await origin.locator(`${R2} .p-book`).selectOption('LUK'); await origin.locator(`${R2} .p-ch`).selectOption('2');
      await origin.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.p-v').options.length > 20, null, { timeout: 15000 });
      await origin.locator(`${R2} .p-v`).selectOption('2'); await origin.locator(`${R2} [data-act="go"]`).click();
      const yvGo = await tYv.waitForURL('https://www.bible.com/bible/1819/LUK.2.2.JA1955', { timeout: 10000 }).then(() => true).catch(() => false);
      await origin.waitForTimeout(800);
      check('（#583）OFF：パネルの「移動」を押すと、そのときだけ他のタブが同じ箇所へ揃う（bible.com は LUK.2.2。BibleGateway は同じ章なので動かない。設定は OFF のまま）', yvGo && tBg.url() === BGL2 && (await sw.evaluate(async () => !(await chrome.storage.sync.get('gva2_ui')).gva2_ui.align)), `${tYv.url()} ${tBg.url()}`);
      await origin.locator(`${R2} .hub [data-act="read"]`).click();
      await origin.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
      await origin.locator(`${R2} .nav [data-act="align"]`).click();
      await origin.waitForTimeout(400);
      const stOn = await sw.evaluate(async () => (await chrome.storage.sync.get('gva2_ui')).gva2_ui.align);
      check('スイッチを ON にすると、設定として保存される（押した直後は他のタブを動かさない）', stOn === true && tYv.url() === 'https://www.bible.com/bible/1819/LUK.2.2.JA1955', String(stOn));
      await origin.locator(`${R2} [data-act="next"]`).click();
      await origin.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.ttl').textContent === 'ルカ 2:3', null, { timeout: 5000 });
      await tYv.waitForURL('https://www.bible.com/bible/1819/LUK.2.3.JA1955', { timeout: 10000 });
      await origin.waitForTimeout(1200);
      check('ON：節を進めると bible.com のタブだけが同じ節（LUK.2.3）へ。章単位のサイト（BibleGateway）は同じ章なので動かない', tYv.url() === 'https://www.bible.com/bible/1819/LUK.2.3.JA1955' && tBg.url() === 'https://www.biblegateway.com/passage/?search=Luke+2&version=JLB', `${tYv.url()} ${tBg.url()}`);
      await origin.locator(`${R2} .nav [data-act="hub"]`).click();
      await origin.locator(`${R2} .p-book`).selectOption('ROM'); await origin.locator(`${R2} .p-ch`).selectOption('8');
      await origin.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.p-v').options.length > 20, null, { timeout: 15000 });
      await origin.locator(`${R2} .p-v`).selectOption('28'); await origin.locator(`${R2} [data-act="go"]`).click();
      await tYv.waitForURL('https://www.bible.com/bible/1819/ROM.8.28.JA1955', { timeout: 10000 });
      await tBg.waitForURL('https://www.biblegateway.com/passage/?search=Romans+8&version=JLB', { timeout: 10000 });
      check('ON：箇所を ローマ 8:28 に変えると、bible.com（節まで・版そのまま）と BibleGateway（章まで・版そのまま）の両方が一斉に移る', true, `${tYv.url()} ${tBg.url()}`);
      await origin.waitForTimeout(1200);
      check('対応外のタブには触れない（bible.com の版一覧・moreskosh のタブ・操作した本人のタブの URL は変わらない）', tVer.url() === 'https://www.bible.com/ja/versions' && tMk.url() === 'https://moreskosh.pages.dev/LUK/2' && origin.url() === 'https://prs.app/ja/bible/luk.2.jdb', `${tVer.url()} ${tMk.url()} ${origin.url()}`);
      /* OFF に戻すと動かない */
      await origin.locator(`${R2} .hub [data-act="align"]`).click();
      await origin.locator(`${R2} .hub [data-act="read"]`).click();
      await origin.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.ttl').textContent === 'ローマ 8:28', null, { timeout: 5000 });
      await origin.locator(`${R2} [data-act="next"]`).click();
      await origin.waitForTimeout(1500);
      check('OFF に戻すと、また動かさない', tYv.url() === 'https://www.bible.com/bible/1819/ROM.8.28.JA1955', tYv.url());
      /* （#583）ON：サイト側の操作で章が移ると、「移動」を押さなくても他のタブが追随する。往復ループは起きない */
      await origin.locator(`${R2} .nav [data-act="align"]`).click();
      await origin.waitForTimeout(800);
      const navreq = () => sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get('gva2_navreq')).gva2_navreq || null));
      const panelOk = (pg) => pg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
      // bible.com（SPA）で次の章へ：ページの URL だけが変わる（サイトが history で書き換えるのと同じ）
      await tYv.evaluate(() => history.pushState({}, '', '/bible/1819/ROM.9.JA1955'));
      const f1 = await Promise.all([
        tBg.waitForURL('https://www.biblegateway.com/passage/?search=Romans+9&version=JLB', { timeout: 10000 }).then(() => true).catch(() => false),
        origin.waitForURL('https://prs.app/ja/bible/rom.9.jdb', { timeout: 10000 }).then(() => true).catch(() => false),
      ]);
      check('（#583）ON：bible.com で次の章（ローマ9）へ移ると、「移動」を押さなくても BibleGateway・PRS のタブが同じ章へ移る', f1.every(Boolean), `${tBg.url()} ${origin.url()}`);
      await panelOk(tBg); await panelOk(origin);
      await origin.waitForTimeout(1500);
      const q1 = await navreq();
      await origin.waitForTimeout(3000);
      check('（#583）ON：追随して書き換えられたタブは再び発動しない（依頼は増えず、どのタブの URL も止まったまま＝往復ループなし）', (await navreq()) === q1 && tYv.url() === 'https://www.bible.com/bible/1819/ROM.9.JA1955' && tBg.url().includes('search=Romans+9') && origin.url() === 'https://prs.app/ja/bible/rom.9.jdb', `${q1} ${tYv.url()} ${tBg.url()} ${origin.url()}`);
      // BibleGateway（ページの読み込み）でサイト内のリンクから次の章へ
      await tBg.goto('https://www.biblegateway.com/passage/?search=Romans+10&version=JLB', { referer: 'https://www.biblegateway.com/passage/?search=Romans+9&version=JLB' });
      const f2 = await Promise.all([
        tYv.waitForURL(/\/bible\/1819\/ROM\.10\.\d+\.JA1955$/, { timeout: 10000 }).then(() => true).catch(() => false),
        origin.waitForURL('https://prs.app/ja/bible/rom.10.jdb', { timeout: 10000 }).then(() => true).catch(() => false),
      ]);
      check('（#583）ON：BibleGateway でサイト内のリンクから次の章（ローマ10。ページの読み込み）へ移っても、bible.com（版そのまま）・PRS が追随する', f2.every(Boolean), `${tYv.url()} ${origin.url()}`);
      await panelOk(tYv); await panelOk(origin); await panelOk(tBg);
      await origin.waitForTimeout(1500);
      const q2 = await navreq(); const u2 = [tYv.url(), tBg.url(), origin.url()].join(' ');
      await origin.waitForTimeout(3000);
      check('（#583）ON：読み込みで移った場合も往復しない（依頼・URL とも止まったまま）', (await navreq()) === q2 && [tYv.url(), tBg.url(), origin.url()].join(' ') === u2, `${q2} ${u2}`);
      // 同じ章の中の節の移動・新しく開いたタブでは発動しない
      await tYv.evaluate(() => history.pushState({}, '', '/bible/1819/ROM.10.9.JA1955'));
      await origin.waitForTimeout(2000);
      const tNew = await mk2('https://www.biblegateway.com/passage/?search=Acts+1&version=JLB'); // リンク元なし（ブックマーク等から新しく開いたタブ）
      await origin.waitForTimeout(2500);
      check('（#583）ON：同じ章の中で節が変わっただけ・別の箇所のタブを新しく開いただけでは、他のタブは動かない', (await navreq()) === q2 && tBg.url() === u2.split(' ')[1] && origin.url() === 'https://prs.app/ja/bible/rom.10.jdb', `${await navreq()} ${tBg.url()} ${origin.url()}`);
      check('（#583）ON の追随で、ページ側にエラーなし', ![origin, tYv, tBg, tNew].some((p) => p.errs.length), [origin, tYv, tBg, tNew].map((p) => p.errs.join(' | ')).join(' / '));
      await tNew.close();
      await sw.evaluate(async () => { const u = (await chrome.storage.sync.get('gva2_ui')).gva2_ui || {}; await chrome.storage.sync.set({ gva2_ui: { ...u, align: false } }); });
      const permsSame = JSON.stringify(manifest.permissions) === '["storage","identity","identity.email"]' && JSON.stringify(manifest.host_permissions) === '["https://moreskosh.com/*","https://moreskosh.pages.dev/*"]' && !manifest.permissions.includes('tabs');
      const ctSrc = fs.readFileSync(path.join(EXT, 'content.js'), 'utf8');
      check('タブを揃えるための権限は増やしていない（tabs なし・host は moreskosh だけ）。移動は location.assign による URL の書き換えだけで、クリック・スクロールの模倣は使わない', permsSame && /location\.assign\(url\)/.test(ctSrc) && !/dispatchEvent|scrollIntoView|elementFromPoint/.test(ctSrc.replace(/\/\/.*$/gm, '')) && (ctSrc.match(/\.click\(\)/g) || []).length === 3 && (ctSrc.match(/\ba\.click\(\)/g) || []).length === 2 && /querySelector\("\.xfer-file"\)\.click\(\)/.test(ctSrc) /* メモ一覧と訳文（#565）の書き出しの a.click()、読み込みのファイル選択（パネル内の input）だけ */, '');
      check('複数タブの確認でページ側にエラーなし', ![origin, tYv, tBg, tVer, tMk].some((p) => p.errs.length), '');
      for (const p of [origin, tYv, tBg, tVer, tMk]) await p.close();
    }

    /* 15（#573）. メニュー・広告・バナーを隠す（実ページの要素を模した試験ページで確認） */
    {
      const page15 = (k, chrome, verseHtml, keep) => `<!doctype html><html><head><meta charset="utf-8"><title>${k}（#573 試験用）</title></head><body>${chrome}<div id="keep-wrap">${verseHtml}</div>${keep}</body></html>`;
      const FX = {
        yv: { url: 'https://www.bible.com/ja/bible/1819/LUK.2.hide.JA1955', hide: ['aside:has(nav)', '#bottom-widgets', '#main ~ footer', "header a[href$='/app']"],
          keep: ['header .keep-books', 'main#main [data-usfm="LUK.2.1"]', 'main#main aside[data-companion]'],
          html: page15('yv', '<aside id="rail"><div><nav aria-label="メインナビゲーション"><a>ホーム</a></nav></div></aside><header><a class="keep-books" href="/ja/bible/1819/LUK.2">聖書の書巻</a><a id="getapp" href="/ja/app">アプリを入手</a></header>', `<main id="main"><span data-usfm="LUK.2.1">${MARKER}1</span><aside data-companion><div role="tablist">コンパニオン</div></aside></main><footer id="ft">フッター</footer>`, '<div id="bottom-widgets"><nav>クイック</nav></div>') },
        bg: { url: 'https://www.biblegateway.com/passage/?search=Luke+2&version=JLB&hide=1', hide: ['[data-raptive-ad]', '.sponsor-ad', '#biblegateway_pushdown', '.passage-middle-ad', '.passage-bottom-ad', 'aside.sidebar-left', '.desktop-menu', '.an-mobile-menu-closed', 'footer.footer-flex-row'],
          keep: ['.search-form-nav', 'span.text.Luke-2-1', 'aside.sidebar-right'],
          html: page15('bg', '<div id="biblegateway_pushdown" class="mobile-pushdown">x</div><div class="an-mobile-menu-closed">m</div><div class="desktop-menu">メニュー</div><div class="search-form-nav">検索</div><aside class="sidebar-left"><div data-raptive-ad id="biblegateway_siderail_left">ad</div></aside>', `<section class="passage-middle-ad"><div class="sponsor-ad">ad</div></section><p><span class="text Luke-2-1">${MARKER}1</span></p><section class="passage-bottom-ad">ad</section>`, '<aside class="sidebar-right"><div class="sidebar-box">res</div></aside><footer class="footer-flex-row">footer</footer>') },
        prs: { url: 'https://prs.app/ja/bible/luk.2.jdb?hide=1', hide: ["footer[class*='Footer_footer__']"], keep: ['div.v[id="LUK.2.1"]', '[class*="Sidebar_sidebar__"]'],
          html: page15('prs', '<div class="Sidebar_sidebar__v6daX">メニュー</div>', `<div class="v" id="LUK.2.1">${MARKER}1</div>`, '<footer class="Footer_footer__UaG1g">フッター</footer>') },
      };
      for (const k of Object.keys(FX)) await ctx.route(FX[k].url.split('?')[0].replace(/\.JA1955$/, '.JA1955') + '*', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FX[k].html }));
      const sitesJs = await (async () => { const vm = require('vm'); const g = { console }; vm.createContext(g); g.globalThis = g; g.CSSStyleSheet = class {}; vm.runInContext(fs.readFileSync(path.join(EXT, 'site.js'), 'utf8'), g); return g.GVA2Site; })();
      check('隠す要素の一覧：bible.com・PRS・BibleGateway の3サイトぶん（実ページで確認した要素だけ）', JSON.stringify(Object.keys(sitesJs.HIDE).sort()) === '["bg","prs","yv"]' && Object.values(sitesJs.HIDE).every((l) => l.length > 0), Object.entries(sitesJs.HIDE).map(([k, l]) => `${k}:${l.length}`).join(' '));
      check('隠さないもの：本文・節の要素（data-usfm／div.v／span.text）・ヘッダーの書の選択・検索は、どのサイトの一覧にも入っていない', Object.values(sitesJs.HIDE).flat().every((sel) => !/data-usfm|div\.v|span\.text|\bheader\b(?! a)|search-form|keep/.test(sel) || /header a\[href/.test(sel)), '');
      const vis2 = (pg, q) => pg.evaluate((q) => { const el = document.querySelector(q); return !!el && getComputedStyle(el).display !== 'none'; }, q);
      for (const k of ['yv', 'bg', 'prs']) {
        const F = FX[k];
        await sw.evaluate(() => chrome.storage.sync.set({ gva2_ui: { dock: false, visible: true } }));
        const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message));
        await pg.goto(F.url);
        await pg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
        const allVis = async (sels) => (await Promise.all(sels.map((q) => vis2(pg, q)))).every(Boolean);
        const noneVis = async (sels) => (await Promise.all(sels.map((q) => vis2(pg, q)))).every((v) => !v);
        const sel0 = F.hide.map((q) => q.replace("header a[href$='/app']", '#getapp'));
        const hubBtn = pg.locator(`${R2} .hub [data-act="hide"]`);
        const off0 = await hubBtn.getAttribute('aria-pressed');
        const domBefore = await pg.evaluate(() => document.body.innerHTML.length + ':' + document.querySelectorAll('*').length + ':' + document.querySelectorAll('[style]').length);
        check(`（${k}）既定は OFF：スイッチは OFF で、メニュー・広告などは普通に表示される`, off0 === 'false' && (await allVis(sel0.map((q) => (k === 'yv' && q === 'aside:has(nav)') ? '#rail' : (k === 'yv' && q === '#main ~ footer') ? '#ft' : q))), off0);
        await hubBtn.click();
        const hidNow = await noneVis(sel0.map((q) => (k === 'yv' && q === 'aside:has(nav)') ? '#rail' : (k === 'yv' && q === '#main ~ footer') ? '#ft' : q));
        const kept = await allVis(F.keep);
        const domAfter = await pg.evaluate(() => document.body.innerHTML.length + ':' + document.querySelectorAll('*').length + ':' + document.querySelectorAll('[style]').length);
        check(`（${k}）ON：メニュー・広告・フッター等が非表示になり、本文・節・ヘッダーの選択などは表示されたまま。要素もスタイル属性も増減しない（シートの付け外しだけ）`, hidNow && kept && domBefore === domAfter, `隠れた=${hidNow} 残った=${kept} ${domBefore} → ${domAfter}`);
        await sw.evaluate(() => 0);
        await pg.waitForTimeout(400);
        await pg.reload();
        await pg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
        check(`（${k}）設定は保存され、再読み込みしても最初から隠れている`, await noneVis(sel0.map((q) => (k === 'yv' && q === 'aside:has(nav)') ? '#rail' : (k === 'yv' && q === '#main ~ footer') ? '#ft' : q)) && (await pg.locator(`${R2} .hub [data-act="hide"]`).getAttribute('aria-pressed')) === 'true', '');
        await pg.locator(`${R2} .hub [data-act="hide"]`).click();
        check(`（${k}）OFF に戻すと、元の表示に戻る`, await allVis(sel0.map((q) => (k === 'yv' && q === 'aside:has(nav)') ? '#rail' : (k === 'yv' && q === '#main ~ footer') ? '#ft' : q)), '');
        await pg.locator(`${R2} .hub [data-act="hide"]`).click(); // ON のまま閉じる
        await pg.waitForTimeout(400);
        await pg.locator(`${R2} [data-act="close"]`).click();
        check(`（${k}）パネルを閉じても、隠す設定はそのまま効く`, await noneVis(sel0.map((q) => (k === 'yv' && q === 'aside:has(nav)') ? '#rail' : (k === 'yv' && q === '#main ~ footer') ? '#ft' : q)), '');
        check(`（${k}）確認でページ側にエラーなし`, !pg.errs.length, pg.errs.join(' | '));
        await pg.close();
      }
      /* （#581）本文を隠さない：HIDE のセレクタに当たる要素の中に節本文がある試験ページで、ON でも全節が見えること */
      {
        const HF = {
          yv: { url: 'https://www.bible.com/ja/bible/1819/LUK.2.verses.JA1955', verses: '[data-usfm^="LUK.2."]', n: 4, gone: '#ft3',
            html: '<aside id="rail2"><nav>n</nav><div id="wrapA"><span data-usfm="LUK.2.1">a</span><span data-usfm="LUK.2.2">b</span></div></aside><div id="main"><span data-usfm="LUK.2.3">c</span></div><footer id="ft2"><span data-usfm="LUK.2.4">d</span></footer><footer id="ft3">フッター</footer>' },
          bg: { url: 'https://www.biblegateway.com/passage/?search=Luke+2&version=JLB&verses=1', verses: 'span.text', n: 3, gone: '.sponsor-ad',
            html: '<aside class="sidebar-left"><div class="passage-text"><span class="text Luke-2-1">a</span></div></aside><div class="passage-middle-ad"><span class="text Luke-2-2">b</span></div><div class="desktop-menu"><div class="passage-text"><span class="text Luke-2-3">c</span></div></div><footer class="footer-flex-row"><span class="text Luke-2-4">d</span></footer><div class="sponsor-ad">広告</div>' },
          prs: { url: 'https://prs.app/ja/bible/luk.2.jdb?verses=1', verses: 'div.v', n: 2, gone: '#ft3',
            html: '<footer class="Footer_footer__Zz9"><div class="v" id="LUK.2.1">a</div><div class="v" id="LUK.2.2">b</div></footer><footer class="Footer_footer__Zz9" id="ft3">フッター</footer>' },
        };
        for (const k of Object.keys(HF)) await ctx.route(HF[k].url.split('?')[0] + '*', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><meta charset="utf-8"></head><body>${HF[k].html}</body></html>` }));
        await sw.evaluate(() => chrome.storage.sync.set({ gva2_ui: { dock: false, visible: true, hide: true } }));
        for (const k of Object.keys(HF)) {
          const H = HF[k];
          const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message));
          await pg.goto(H.url);
          await pg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
          await pg.waitForTimeout(400);
          const r = await pg.evaluate(({ verses, gone }) => {
            const vs = [...document.querySelectorAll(verses)];
            const hiddenAnc = (el) => { for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).display === 'none') return true; return false; };
            const g = document.querySelector(gone);
            return { n: vs.length, hiddenVerses: vs.filter(hiddenAnc).length, goneHidden: g ? getComputedStyle(g).display === 'none' : null };
          }, H);
          check(`（${k}）#581 隠す設定が ON でも、節本文の要素は1つも隠れない（本文を含む枠・祖先も隠さない）`, r.n >= H.n && r.hiddenVerses === 0, JSON.stringify(r));
          check(`（${k}）#581 本文を含まない従来の対象（フッター・広告）は引き続き隠れる`, r.goneHidden === true, JSON.stringify(r));
          check(`（${k}）#581 確認でページ側にエラーなし`, !pg.errs.length, pg.errs.join(' | '));
          await pg.close();
        }
      }
      /* 対象外のサイト（moreskosh）にはスイッチが出ない */
      await sw.evaluate(() => chrome.storage.sync.set({ gva2_ui: { dock: false, visible: true, hide: true } }));
      const mpg = await ctx.newPage();
      await mpg.goto('https://moreskosh.pages.dev/LUK/2');
      await mpg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref'), null, { timeout: 20000 });
      check('対象外のサイト（moreskosh）では、隠すスイッチは出ない', await mpg.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.hub [data-act="hide"]').hidden), '');
      await mpg.close();
      await sw.evaluate(() => chrome.storage.sync.remove('gva2_ui'));
      for (const k of Object.keys(FX)) await ctx.unroute(FX[k].url.split('?')[0] + '*').catch(() => {});
      const readme = fs.readFileSync(path.join(EXT, 'README.md'), 'utf8');
      check('README に、メニュー・広告を隠す機能と、サイト側のマークアップが変わるとセレクタがずれる保守の注意が書かれている', /メニュー・広告を隠す/.test(readme) && /セレクタ/.test(readme) && /保守/.test(readme), '');
    }

    /* #569. メモと設定を Chrome 同期（chrome.storage.sync）へ */
    const clearAll = () => sw.evaluate(async () => { await chrome.storage.sync.clear(); await chrome.storage.local.remove(['gva2_memo', 'gva2_ui']); });
    await clearAll();
    // 移行：local のメモ（#568 までの形）と設定が、sync へ移り、失われない。載らない巨大メモは local に残る。何度走っても同じ
    const big = 'あ'.repeat(3000); // 9000 バイト超＝1項目の上限（約8KB）を超える
    await sw.evaluate((big) => chrome.storage.local.set({
      gva2_memo: { 'LUK.2.1|gloss|prs:jdb': '移行するメモ1', 'LUK.2.2|greek|-': '移行するメモ2', 'LUK.2.9|gloss|-': big },
      gva2_ui: { dock: false, visible: true, dockWidth: 333 },
    }), big);
    await sw.evaluate(() => migrateStorage());
    const mg = await sw.evaluate(async () => ({ sy: await chrome.storage.sync.get(null), lo: await chrome.storage.local.get(null) }));
    check('移行：local のメモが sync へ移り（失われない）、設定も sync へ移って local から消える', mg.sy['gva2m|LUK.2.1|gloss|prs:jdb'] === '移行するメモ1' && mg.sy['gva2m|LUK.2.2|greek|-'] === '移行するメモ2' && mg.sy.gva2_ui && mg.sy.gva2_ui.dockWidth === 333 && mg.lo.gva2_ui === undefined, JSON.stringify(Object.keys(mg.sy)));
    check('移行：1項目の上限（約8KB）を超えるメモは sync に載せず、local の gva2_memo に残る（捨てない）', mg.sy['gva2m|LUK.2.9|gloss|-'] === undefined && mg.lo.gva2_memo && Object.keys(mg.lo.gva2_memo).join() === 'LUK.2.9|gloss|-' && mg.lo.gva2_memo['LUK.2.9|gloss|-'] === big, Object.keys(mg.lo.gva2_memo || {}).join());
    await sw.evaluate(() => migrateStorage());
    const mg2 = await sw.evaluate(async () => ({ sy: Object.keys(await chrome.storage.sync.get(null)).sort().join(), lo: JSON.stringify(Object.keys((await chrome.storage.local.get('gva2_memo')).gva2_memo || {})) }));
    check('移行は何度走っても同じ結果（件数も内容も変わらない）', mg2.sy === Object.keys(mg.sy).sort().join() && mg2.lo === JSON.stringify(Object.keys(mg.lo.gva2_memo)), mg2.sy);
    // 容量：sync が上限に近いフィクスチャで、パネルに表示が出る・保存が黙って落ちない
    await sw.evaluate(async () => {
      const fill = {};
      for (let i = 0; i < 12; i++) fill['gva2m|JHN.1.' + (i + 1) + '|gloss|-'] = 'い'.repeat(2640); // 1件 約7.8KB × 12 ≒ 94KB（8KB の上限の内側）
      await chrome.storage.sync.set(fill);
    });
    const q0 = await sw.evaluate(() => GVA2Store.create({ sync: chrome.storage.sync, local: chrome.storage.local }).usage());
    check('容量の測定：使用量が約80%を超え、この端末だけのメモの件数も数える', q0.ratio >= 0.8 && q0.overflow === 1 && q0.near, JSON.stringify(q0));
    const qp = await openHub('prs', { dock: false, visible: true, ref: { book: 'LUK', chapter: 2, verse: 1 } });
    const qs = await qp.evaluate(() => { const q = document.querySelector('#gva2-root').shadowRoot.querySelector('.memo-q'); return { hidden: q.hidden, text: q.textContent }; });
    check('容量上限に近いとき、パネルに使用量と「この端末だけにあるメモ」の件数が出る（黙っていない）', !qs.hidden && /同期の使用量：\d+KB／約\d+KB/.test(qs.text) && /上限に近づいています|上限です/.test(qs.text) && /この端末だけにあるメモ：1件/.test(qs.text), qs.text);
    await qp.locator(`${R2} .hub [data-act="read"]`).click();
    await qp.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
    await qp.locator(`${R2} .memo-t`).fill('う'.repeat(2000)); // 約6KB：残りの容量（約5KB）に収まらない
    await qp.waitForTimeout(1200);
    const qst = await qp.locator(`${R2} .memo-st`).textContent();
    const after2 = await sw.evaluate(async () => ({ sy: await chrome.storage.sync.get(null), lo: (await chrome.storage.local.get('gva2_memo')).gva2_memo || {} }));
    const lk = 'LUK.2.1|gloss|prs:jdb';
    check('上限を超える保存は、メモを失わず local に残し、「同期せず、この端末だけに保存しました」と表示する', /同期の容量の上限のため、同期せず、この端末だけに保存しました/.test(qst) && lk in after2.lo && after2.lo[lk].length === 2000 && after2.sy['gva2m|' + lk] === undefined, qst);
    await qp.close();
    // 上限を超えるときに、同期側の古い版が残って優先されない／消せば両方から消える
    const rm = await sw.evaluate(async () => { const st = GVA2Store.create({ sync: chrome.storage.sync, local: chrome.storage.local }); await st.saveMemo('LUK.2.1|gloss|prs:jdb', ''); const m = await st.loadMemos(); return Object.keys(m.data).includes('LUK.2.1|gloss|prs:jdb'); });
    check('メモを空にすると sync・local の両方から消える', rm === false, '');
    // 容量に余裕があれば、再び sync に載る
    await clearAll();
    const st1 = await sw.evaluate(async () => { const st = GVA2Store.create({ sync: chrome.storage.sync, local: chrome.storage.local }); const r = await st.saveMemo('LUK.2.5|gloss|-', '普通のメモ'); return { r, sy: (await chrome.storage.sync.get(null))['gva2m|LUK.2.5|gloss|-'] }; });
    check('容量に余裕があれば sync に保存される（where=sync）', st1.r.where === 'sync' && st1.sy === '普通のメモ', JSON.stringify(st1));
    // 設定が sync にあり、別のタブ・端末で読める
    await sw.evaluate(() => chrome.storage.sync.set({ gva2_ui: { dock: false, visible: true, dockWidth: 360, hide: false } }));
    const cp = await openHub('prs', { dock: true, dockWidth: 456, visible: true });
    const cst569 = await sw.evaluate(async () => ({ sy: (await chrome.storage.sync.get('gva2_ui')).gva2_ui, lo: (await chrome.storage.local.get('gva2_ui')).gva2_ui }));
    check('パネルの設定は sync に置かれ、local には作られない', cst569.sy && cst569.sy.dockWidth === 456 && cst569.lo === undefined, JSON.stringify(cst569));
    await cp.close();
    // manifest：権限は storage のまま。自前サーバーへの送信は無い
    const mf569 = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
    const stSrc = fs.readFileSync(path.join(EXT, 'store.js'), 'utf8');
    check('同期のための権限は増えていない（sync も storage の権限。identity 系は #564 の判定用）。store.js に通信（fetch／XMLHttpRequest／sendBeacon）が無い', JSON.stringify(mf569.permissions) === '["storage","identity","identity.email"]' && !/\b(fetch|XMLHttpRequest|sendBeacon)\s*\(/.test(stSrc), '');
    await clearAll();

    /* #564. 訳文の取り込み・端末内保存・比較セット・比較表示・有効化の条件 */
    {
      const IF = require('./import-fixtures.cjs');
      const IMP_ROUTES = [];
      for (const k of Object.keys(IF.pages)) {
        const pgDef = IF.pages[k];
        const match = (u) => u.href === pgDef.url;
        IMP_ROUTES.push(match);
        await ctx.route(match, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pgDef.html() }));
      }
      /* v1（#559）の抽出部：ブランチ work/prep-extension-v1 の extension/content.js から、書名表と importSiteOf〜importText を取り出す */
      let v1Code = null;
      for (const ref of ['origin/work/prep-extension-v1', 'work/prep-extension-v1']) {
        try {
          const v1 = require('child_process').execFileSync('git', ['show', `${ref}:extension/content.js`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
          v1Code = v1.slice(v1.indexOf('  const BOOK_ORDER = ['), v1.indexOf('  const TENSE')) + v1.slice(v1.indexOf('  function importSiteOf(hostname) {'), v1.indexOf('  const prepUrl = (res) =>'));
          break;
        } catch (e) { /* 次の参照を試す */ }
      }
      check('（#564）比較の基準：v1（#559）の抽出部をブランチ work/prep-extension-v1 から読める', !!v1Code, '');
      const v2Src = fs.readFileSync(path.join(EXT, 'books.js'), 'utf8') + '\n' + fs.readFileSync(path.join(EXT, 'importer.js'), 'utf8');
      const RANGES = [[1, 5], [14, 14], [29, 32], [2, 2], [10, 10], [31, 31], [1, 52]];
      const runBoth = (pg) => pg.evaluate(({ v1Code, v2Src, ranges }) => {
        const v1 = new Function(`${v1Code}; return { extractRange, importText, importSiteOf };`)();
        (0, eval)(v2Src);
        const v2 = globalThis.GVA2Import;
        const out = [];
        for (const [a, b] of ranges) {
          const ref = { book: 'LUK', chapter: 2 };
          const r1 = v1.extractRange(v1.importSiteOf(location.hostname), ref, a, b);
          const r2 = v2.extractRange(v2.importSiteOf(location.hostname), ref, a, b);
          out.push({ range: `${a}-${b}`, r1, r2, t1: r1.verses.length ? v1.importText(r1) : '', t2: r2.verses.length ? v2.importText(r2) : '' });
        }
        return out;
      }, { v1Code, v2Src, ranges: RANGES });
      const SITE_NAME = { prs: 'PRS', yv: 'YouVersion', bg: 'BibleGateway' };
      const v1Text = {};
      for (const k of Object.keys(IF.pages)) {
        const pg = await ctx.newPage();
        await pg.goto(IF.pages[k].url);
        const rs = v1Code ? await runBoth(pg) : [];
        await pg.close();
        const same = rs.length === RANGES.length && rs.every((x) => JSON.stringify(x.r1) === JSON.stringify(x.r2) && x.t1 === x.t2);
        check(`（#564）抽出が #559 と同じ結果（${SITE_NAME[k]}：範囲 ${RANGES.map((r) => r.join('–')).join('／')}。節の本文・取れなかった節・訳名・エラー・送る文の全体）`, same, same ? '' : JSON.stringify(rs.filter((x) => JSON.stringify(x.r1) !== JSON.stringify(x.r2) || x.t1 !== x.t2)).slice(0, 600));
        const by = Object.fromEntries(rs.map((x) => [x.range, x.r2]));
        v1Text[k] = Object.fromEntries(rs.map((x) => [x.range, x.t1]));
        const t = (r, v) => ((by[r] || { verses: [] }).verses.find((x) => x.v === v) || {}).text;
        const want = {
          prs: { v2: '第2節のダミー本文です漢字を含む', v14: '第14節のダミー本文です詩の続きの行さらに続く行', ver: '新改訳2017' },
          yv: { v2: '第2節のダミー本文です', v14: '第14節のダミー本文です詩の続きの行', ver: '新共同訳' },
          bg: { v2: 'dummy text of verse 2 and more', v14: 'dummy text of verse 14 poetry continuation', ver: 'NIV' },
        }[k];
        const r29 = by['29-32'] || { verses: [], missing: [] };
        check(`（#564）${SITE_NAME[k]}：番号・ふりがな・脚注・相互参照・見出しが本文に入らず、詩の続きは同じ節に連結され、訳名「${want.ver}」が入る`, t('2-2', 2) === want.v2 && t('14-14', 14) === want.v14 && (by['1-5'] || {}).version === want.ver && !/^\d/.test(t('1-5', 1) || '1') && (k !== 'bg' || t('1-5', 1) === 'dummy text of verse 1') && (k !== 'bg' || t('10-10', 10) === 'dummy text of verse 10 spoken'), JSON.stringify({ v2: t('2-2', 2), v14: t('14-14', 14), ver: (by['1-5'] || {}).version, v1: t('1-5', 1) }));
        check(`（#564）${SITE_NAME[k]}：取れなかった節（31）は missing に出て本文に入らない。1節も取れない範囲（31だけ）はエラーで止まる`, JSON.stringify(r29.missing) === '[31]' && r29.verses.map((x) => x.v).join() === '29,30,32' && !!(by['31-31'] || {}).error && (by['31-31'] || { verses: [1] }).verses.length === 0, JSON.stringify(r29.missing));
      }

      /* 有効化の条件（仕様6・判定方法 B）：本人のアカウントでないと、取り込みの UI は一切出ない */
      const OWNER_TEST = 'owner@example.test';
      const setOwner = (on) => sw.evaluate(async ({ on, em }) => {
        chrome.identity.getProfileUserInfo = async () => ({ email: on ? em : 'someone-else@example.test', id: '1' });
        const h = await GVA2Import.hashEmail(em);
        GVA2Import.isOwnerHash = (x) => x === h;
      }, { on, em: OWNER_TEST });
      const realCheck = await sw.evaluate(async () => {
        const info = await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' }).catch((e) => ({ err: String(e) }));
        return { info, other: GVA2Import.isOwnerHash(await GVA2Import.hashEmail('someone@example.com')), owner: await ownerStatus() };
      });
      check('（#564 仕様6）有効化の判定は Chrome のアカウントで行う：ログインしていない状態・別のアドレスでは本人と判定しない', realCheck.owner === false && realCheck.other === false, JSON.stringify(realCheck));
      const openImp = async (k, ui) => {
        await sw.evaluate((u) => chrome.storage.sync.set({ gva2_ui: u }), { dock: false, visible: true, ref: { book: 'LUK', chapter: 2, verse: 1 }, ...(ui || {}) });
        const pg = await ctx.newPage();
        pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message));
        await pg.goto(IF.pages[k].url);
        await pg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
        await pg.waitForTimeout(300); // 判定の応答を待つ
        await pg.locator(`${R2} .hub [data-act="read"]`).click();
        await pg.waitForFunction(() => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.blk').length > 0, null, { timeout: 15000 });
        return pg;
      };
      const S2 = (pg, fn, arg) => pg.evaluate(fn, arg);
      const impState = (pg) => S2(pg, () => { const r = document.querySelector('#gva2-root').shadowRoot; const b = r.querySelector('[data-act="imp"]'); return { btn: !!b && !b.hidden && getComputedStyle(b).display !== 'none', imp: !!r.querySelector('.imp:not([hidden])'), rows: r.querySelectorAll('.row-tr').length, reg: !r.querySelector('.reg').hidden }; });
      await sw.evaluate(() => chrome.storage.local.set({ gva2_texts: { 'LUK.2': { entries: [{ label: '保存済みの訳', verses: { 1: '保存済みの本文' } }], set: ['保存済みの訳'] } } }));
      const np0 = await openImp('prs');
      const st0 = await impState(np0);
      check('（#564 仕様6）本人のアカウントでなければ、取り込みの UI（⇩・取り込み欄・保存済みの訳の行・有効の一文）が出ない', !st0.btn && !st0.imp && st0.rows === 0 && !st0.reg, JSON.stringify(st0));
      await np0.close();
      await sw.evaluate(() => chrome.storage.local.remove('gva2_texts'));

      await setOwner(true);
      const ip = await openImp('prs');
      const st1 = await impState(ip);
      check('（#564 仕様6）本人のアカウントなら「⇩」が出る（単独表示）。選択画面に「有効」の一文が出る', st1.btn && st1.reg, JSON.stringify(st1));
      await ip.locator(`${R2} [data-act="imp"]`).click();
      const chips = await S2(ip, () => document.querySelector('#gva2-root').shadowRoot.querySelectorAll('[data-act="imp-chip"]').length);
      const nVerses = new Set(local('LUK', 2).map((t) => t.verse)).size;
      check(`（#564）「⇩」で取り込み欄が開き、表示中の章の節チップ（${nVerses}個）が出る`, chips === nVerses, String(chips));
      const chip = (v) => ip.locator(`${R2} [data-act="imp-chip"][data-v="${v}"]`).click();
      const inRange = () => S2(ip, () => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('[data-act="imp-chip"].in-range')].map((b) => Number(b.dataset.v)));
      // 範囲を a〜b にする（#559 と同じ操作：開始節を選び直してから終了節）。開いた直後は表示中の節が開始節として選ばれている
      const pick = async (a, b) => { await chip(a); const r = await inRange(); if (!(r.length === 1 && r[0] === a)) await chip(a); if (b !== a) await chip(b); };
      // 開いた直後は表示中の節（1）が開始節：次に押した節（5）までが範囲になる（#559 の既定と同じ）
      await chip(5);
      const rng = await S2(ip, () => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('[data-act="imp-chip"].in-range')].map((b) => b.dataset.v).join());
      check('（#564）節チップで範囲指定（#559 と同じ：開いた直後は表示中の節が開始、押した節が終了）：1→5', rng === '1,2,3,4,5', rng);
      await ip.locator(`${R2} [data-act="imp-run"]`).click();
      await ip.waitForFunction(() => !!document.querySelector('#gva2-root').shadowRoot.querySelector('.imp-pre'), null, { timeout: 5000 });
      const pre = await S2(ip, () => { const r = document.querySelector('#gva2-root').shadowRoot; return { lines: [...r.querySelectorAll('.imp-pre > div')].map((d) => d.textContent), name: r.querySelector('.imp-name').value, sum: r.querySelector('.imp-sum').textContent }; });
      check('（#564）プレビュー：出典ラベル行と節ごとの本文が、#559 の送る文と同じ。訳名欄にラベル行の訳名「新改訳2017」が自動で入る', pre.lines.join('\n') === v1Text.prs['1-5'] && pre.name === '新改訳2017' && /すべて読み取りました/.test(pre.sum), JSON.stringify(pre).slice(0, 300));
      await ip.locator(`${R2} [data-act="imp-save"]`).click();
      await ip.waitForTimeout(300);
      const sv1 = await sw.evaluate(async () => (await chrome.storage.local.get('gva2_texts')).gva2_texts);
      const want15 = Object.fromEntries([1, 2, 3, 4, 5].map((v) => [String(v), v1Text.prs['1-5'].split('\n')[v].replace(/^\d+ /, '')]));
      check('（#564）「保存する」で chrome.storage.local の gva2_texts に、{ "LUK.2": { entries: [{ label, verses }], set } } の形で保存（ラベル行は本文に入らない）', JSON.stringify(sv1) === JSON.stringify({ 'LUK.2': { entries: [{ label: '新改訳2017', verses: want15 }], set: ['新改訳2017'] } }), JSON.stringify(sv1).slice(0, 300));
      const rowsOf = (pg, v) => S2(pg, (v) => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll(`.blk[data-v="${v}"] .row-tr`)].map((r) => r.querySelector('.tag').textContent + '｜' + (r.querySelector('.miss') ? '（未入力）' : r.textContent.slice(r.querySelector('.tag').textContent.length))), v);
      const r1 = await rowsOf(ip, 1), r6 = await rowsOf(ip, 6);
      check('（#564）比較表示：保存した訳の行がギリシャ語の下に積まれ、無い節は「（未入力）」の行', JSON.stringify(r1) === JSON.stringify([`新改訳2017｜${want15[1]}`]) && JSON.stringify(r6) === JSON.stringify(['新改訳2017｜（未入力）']), JSON.stringify({ r1, r6 }));
      await ip.locator(`${R2} .vh[data-v="3"]`).click();
      const hl = await S2(ip, () => { const r = document.querySelector('#gva2-root').shadowRoot; const b = r.querySelector('.blk.is-sel'); return { v: b && b.dataset.v, tr: b ? b.querySelectorAll('.row-tr').length : 0, bg: b ? getComputedStyle(b.querySelector('.rows')).backgroundColor : '' }; });
      check('（#564）節番号を押すと、その節のブロック全体（ギリシャ語と訳の行）がハイライトされる', hl.v === '3' && hl.tr === 1 && hl.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(hl));
      // 訳名欄を本人が触った後は上書きしない／取れなかった節の明示
      await ip.locator(`${R2} .imp-name`).fill('自分で付けた訳名');
      await pick(29, 32);
      await ip.locator(`${R2} [data-act="imp-run"]`).click();
      await ip.waitForFunction(() => !!document.querySelector('#gva2-root').shadowRoot.querySelector('.imp-miss'), null, { timeout: 5000 });
      const pre2 = await S2(ip, () => { const r = document.querySelector('#gva2-root').shadowRoot; return { name: r.querySelector('.imp-name').value, miss: [...r.querySelectorAll('.imp-miss')].map((d) => d.textContent), sum: r.querySelector('.imp-sum').textContent }; });
      check('（#564）訳名欄を本人が触った後は、取り込み直しても訳名を上書きしない。取れなかった節（31）を明示する', pre2.name === '自分で付けた訳名' && JSON.stringify(pre2.miss) === '["31（取れませんでした）"]' && /取れなかった節：31/.test(pre2.sum), JSON.stringify(pre2));
      await ip.locator(`${R2} [data-act="imp-save"]`).click();
      await ip.waitForTimeout(300);
      // 0節なら止める
      await pick(31, 31);
      await ip.locator(`${R2} [data-act="imp-run"]`).click();
      const zero = await S2(ip, () => { const r = document.querySelector('#gva2-root').shadowRoot; return { alert: (r.querySelector('.imp [role="alert"]') || {}).textContent || '', save: !!r.querySelector('[data-act="imp-save"]'), send: !!r.querySelector('[data-act="imp-send"]') }; });
      check('（#564）1節も取れない範囲（31だけ）は、エラーを出して止まる（保存・/prep へ送るのボタンを出さない）', /1つも読み取れませんでした/.test(zero.alert) && !zero.save && !zero.send, JSON.stringify(zero));
      // 比較セットの操作
      const setNow = async () => (((await sw.evaluate(async () => (await chrome.storage.local.get('gva2_texts')).gva2_texts)) || {})['LUK.2'] || {}).set;
      const listNow = () => S2(ip, () => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.set-list li')].map((li) => li.querySelector('.sl-name').textContent + '｜' + li.querySelector('.sl-st').textContent));
      await ip.screenshot({ path: path.join(os.tmpdir(), 'gva2-import.png') });
      check('（#564）比較セット：2訳目が末尾に加わり、各訳の「取り込み済み（n節）」が出る', JSON.stringify(await setNow()) === '["新改訳2017","自分で付けた訳名"]' && JSON.stringify(await listNow()) === '["新改訳2017｜取り込み済み（5節）","自分で付けた訳名｜取り込み済み（3節）"]', JSON.stringify(await listNow()));
      await ip.locator(`${R2} .set-plan-in`).fill('ESV');
      await ip.locator(`${R2} [data-act="set-plan"]`).click(); await ip.waitForTimeout(200);
      const l3 = await listNow();
      check('（#564）まだ取り込んでいない訳名を予定として加えられる（「まだ」と出て、比較表示には全節「（未入力）」の行）', JSON.stringify(await setNow()) === '["新改訳2017","自分で付けた訳名","ESV"]' && l3[2] === 'ESV｜まだ' && JSON.stringify(await rowsOf(ip, 1)) === JSON.stringify([`新改訳2017｜${want15[1]}`, '自分で付けた訳名｜（未入力）', 'ESV｜（未入力）']), JSON.stringify(l3));
      await ip.locator(`${R2} [data-act="set-up"][data-label="ESV"]`).click(); await ip.waitForTimeout(200);
      check('（#564）↑ で並べ替えると、比較表示の行の順も変わる', JSON.stringify(await setNow()) === '["新改訳2017","ESV","自分で付けた訳名"]' && (await rowsOf(ip, 29)).map((x) => x.split('｜')[0]).join() === '新改訳2017,ESV,自分で付けた訳名', '');
      await ip.locator(`${R2} [data-act="set-unset"][data-label="自分で付けた訳名"]`).click(); await ip.waitForTimeout(200);
      const l4 = await listNow();
      check('（#564）セットから外すと比較表示から消え、本文は残って一覧に「セット外」と出る', JSON.stringify(await setNow()) === '["新改訳2017","ESV"]' && !(await rowsOf(ip, 29)).some((x) => x.startsWith('自分で付けた訳名')) && l4.includes('自分で付けた訳名｜取り込み済み（3節）・セット外'), JSON.stringify(l4));
      await ip.locator(`${R2} [data-act="set-add"][data-label="自分で付けた訳名"]`).click(); await ip.waitForTimeout(200);
      await ip.locator(`${R2} [data-act="set-remove"][data-label="ESV"]`).click(); await ip.waitForTimeout(200);
      check('（#564）セットに加え直せる。削除するとその訳はセットと一覧から消える', JSON.stringify(await setNow()) === '["新改訳2017","自分で付けた訳名"]' && !(await listNow()).some((x) => x.startsWith('ESV')), JSON.stringify(await listNow()));
      // /prep へ送る（#559 と同じ：クリップボード＋新しいタブ）
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://prs.app' }).catch(() => {});
      await pick(1, 5);
      await ip.locator(`${R2} [data-act="imp-run"]`).click();
      await ip.waitForFunction(() => !!document.querySelector('#gva2-root').shadowRoot.querySelector('[data-act="imp-send"]'), null, { timeout: 5000 });
      const [prepTab] = await Promise.all([ctx.waitForEvent('page', { timeout: 10000 }).catch(() => null), ip.locator(`${R2} [data-act="imp-send"]`).click()]);
      const clip = await ip.evaluate(() => navigator.clipboard.readText().catch(() => null));
      check('（#564）「/prep へ送る」は残っている：送る文（#559 と同じ）をクリップボードに入れ、/prep/compare?ref=LUK.2.1-5 を新しいタブで開く', !!prepTab && prepTab.url() === 'https://moreskosh.com/prep/compare?ref=LUK.2.1-5' && clip === v1Text.prs['1-5'], `${prepTab && prepTab.url()} ${clip === v1Text.prs['1-5']}`);
      if (prepTab) await prepTab.close();
      check('（#564）確認でページ側にエラーなし', !ip.errs.length, ip.errs.join(' | '));
      await ip.close();
      // 再表示で比較が復元される
      const rp = await openImp('prs');
      const rr = await rowsOf(rp, 1);
      check('（#564）保存→パネルを開き直すと、比較セットの順で訳の行が復元される', JSON.stringify(rr) === JSON.stringify([`新改訳2017｜${want15[1]}`, '自分で付けた訳名｜（未入力）']), JSON.stringify(rr));
      await rp.close();
      // 他の2サイトでも、パネルからの取り込みが #559 の送る文と同じになる
      for (const k of ['yv', 'bg']) {
        const kp = await openImp(k);
        await kp.locator(`${R2} [data-act="imp"]`).click();
        await kp.locator(`${R2} [data-act="imp-chip"][data-v="14"]`).click(); // 開始節 1 → 範囲 1–14
        await kp.locator(`${R2} [data-act="imp-chip"][data-v="14"]`).click(); // 選び直し：14 だけ
        await kp.locator(`${R2} [data-act="imp-run"]`).click();
        await kp.waitForFunction(() => !!document.querySelector('#gva2-root').shadowRoot.querySelector('.imp-pre'), null, { timeout: 5000 });
        const lines = await S2(kp, () => [...document.querySelector('#gva2-root').shadowRoot.querySelectorAll('.imp-pre > div')].map((d) => d.textContent).join('\n'));
        check(`（#564）${SITE_NAME[k]} でもパネルからの取り込み（14節・詩の続き）のプレビューが #559 の送る文と同じ`, lines === v1Text[k]['14-14'], lines);
        await kp.close();
      }
      // 本人でなくなれば（ログアウト・別のアカウント）、保存済みでも出さない
      await setOwner(false);
      const op = await openImp('prs');
      const st2 = await impState(op);
      check('（#564 仕様6）本人のアカウントでなくなると、保存済みの訳文があっても取り込みの UI と訳の行は出ない', !st2.btn && st2.rows === 0 && !st2.reg, JSON.stringify(st2));
      await op.close();
      // 送信なし・保存先（コード確認と保存の中身）
      const syncAll = await sw.evaluate(async () => JSON.stringify(await chrome.storage.sync.get(null)));
      check('（#564）訳文は chrome.storage.sync（同期）には入らない', !syncAll.includes('ダミー本文') && !syncAll.includes('gva2_texts'), '');
      const impSrc = fs.readFileSync(path.join(EXT, 'importer.js'), 'utf8');
      const ctSrc2 = fs.readFileSync(path.join(EXT, 'content.js'), 'utf8');
      const bgSrc2 = fs.readFileSync(path.join(EXT, 'background.js'), 'utf8');
      const ownerFn = bgSrc2.slice(bgSrc2.indexOf('async function ownerStatus'), bgSrc2.indexOf('chrome.runtime.onMessage.addListener', bgSrc2.indexOf('async function ownerStatus')));
      check('（#564）送信なし（コード確認）：importer.js・content.js に fetch／XMLHttpRequest／sendBeacon／WebSocket が無く、訳文の保存は chrome.storage.local だけ。判定（ownerStatus）は通信しない',
        !/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket)\s*\(/.test(impSrc + ctSrc2) && !/storage\.sync[^\n]*TEXTS_KEY|TEXTS_KEY[^\n]*storage\.sync/.test(ctSrc2) && /chrome\.storage\.local\.set\(\{ \[I\.TEXTS_KEY\]/.test(ctSrc2) && !/fetch\s*\(/.test(ownerFn) && ownerFn.length > 0, '');
      check('（#564）ページの本文を読むのは importer.js の抽出だけで、呼ぶのは content.js の runImport の1か所（本人のときだけ）', (ctSrc2.match(/I\.extractRange\(/g) || []).length === 1 && /function runImport\(\) \{\n\s*if \(!imp \|\| !regOk/.test(ctSrc2), '');
      check('（#564）本人のアドレスはコードに書かない（ハッシュだけ）', !/@gmail\.com|minamida/i.test(impSrc + ctSrc2 + bgSrc2 + fs.readFileSync(path.join(EXT, 'README.md'), 'utf8')) && /OWNER_HASH = "[0-9a-f]{64}"/.test(impSrc), '');
      await sw.evaluate(() => chrome.storage.local.remove('gva2_texts'));
      for (const m of IMP_ROUTES) await ctx.unroute(m).catch(() => {});
    }

    /* #565. /prep との橋渡し（同じ端末）と、訳文の書き出し・読み込み */
    {
      const X = (() => { const vm = require('vm'); const sb = {}; sb.globalThis = sb; vm.createContext(sb); for (const f of ['books.js', 'importer.js', 'transfer.js']) vm.runInContext(fs.readFileSync(path.join(EXT, f), 'utf8'), sb, { filename: f }); return sb.GVA2Transfer; })();
      const OWNER_TEST = 'owner@example.test';
      const setOwner = (on) => sw.evaluate(async ({ on, em }) => {
        chrome.identity.getProfileUserInfo = async () => ({ email: on ? em : 'someone-else@example.test', id: '1' });
        const h = await GVA2Import.hashEmail(em);
        GVA2Import.isOwnerHash = (x) => x === h;
      }, { on, em: OWNER_TEST });
      const SEED = {
        'LUK.2': { entries: [{ label: '新改訳2017', verses: { 1: 'ルカ2の1の本文', 3: 'ルカ2の3の本文' } }, { label: 'セット外の訳', verses: { 2: '外の本文' } }], set: ['新改訳2017', '予定の訳'] },
        'ROM.1': { entries: [{ label: 'NIV', verses: { 1: 'Paul, a servant' } }], set: ['NIV'] },
      };
      const MEMOS = { 'LUK.2.3|gloss|yv:1819': '3節の観察メモ', 'LUK.2.3|greek|-': 'ギリシャ語で見たメモ', 'LUK.2.10|gloss|prs:sky17': '10節の下書き', 'LUK.3.1|gloss|-': '別の章のメモ', 'LUK.21.1|gloss|-': '21章のメモ' };
      await sw.evaluate(async ({ seed, memos }) => {
        await chrome.storage.local.set({ gva2_texts: seed });
        const st = GVA2Store.create({ sync: chrome.storage.sync, local: chrome.storage.local });
        for (const [k, t] of Object.entries(memos)) await st.saveMemo(k, t);
      }, { seed: SEED, memos: MEMOS });
      const blank = (title) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body></body></html>`;
      const PREVIEW = 'https://pr-565.moreskosh.pages.dev';
      await ctx.route(`${PREVIEW}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: blank('プレビュー（試験用）') }));
      await ctx.route('https://evil.example/**', (r) => {
        const u = new URL(r.request().url());
        if (u.pathname === '/frame') return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body><script>window.got=[];window.addEventListener("message",(e)=>window.got.push(e.data));parent.postMessage({source:"moreskosh-prep",proto:1,type:"request",id:"from-iframe",book:"LUK",chapter:2},"*");parent.postMessage({source:"moreskosh-prep",proto:1,type:"ping"},"*");</script></body></html>' });
        return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: blank('他のオリジン（試験用）') });
      });
      /* ページ側の振る舞い：ping と request を送り、拡張からの返事を集める（返事は postMessage でだけ来る） */
      const talk = (pg, req) => pg.evaluate(async (req) => {
        const got = [];
        const on = (e) => { if (e.data && e.data.source === 'moreskosh-ext') got.push({ data: e.data, origin: e.origin, self: e.source === window }); };
        window.addEventListener('message', on);
        window.postMessage({ source: 'moreskosh-prep', proto: 1, type: 'ping' }, location.origin);
        for (const r of req) window.postMessage({ source: 'moreskosh-prep', proto: 1, type: 'request', ...r }, location.origin);
        await new Promise((res) => setTimeout(res, 1500));
        window.removeEventListener('message', on);
        return got;
      }, req);
      const want = X.bridgePayload(SEED, MEMOS, 'LUK', 2);
      const bp = await ctx.newPage();
      await bp.goto('https://moreskosh.pages.dev/prep/compare?ref=LUK.2.1-5');
      await bp.waitForTimeout(500);
      const g1 = await talk(bp, [{ id: 'r1', book: 'LUK', chapter: 2 }, { id: 'r2', book: 'LUK', chapter: 99 }]);
      const hello = g1.filter((x) => x.data.type === 'hello');
      const rep1 = g1.find((x) => x.data.type === 'reply' && x.data.id === 'r1');
      const rep2 = g1.find((x) => x.data.type === 'reply' && x.data.id === 'r2');
      check('（#565 仕様1）/prep のページが合図（ping）を送ると、拡張は「ある」という合図（hello）だけを返す（保存分は含めない）', hello.length >= 1 && hello.every((x) => x.self && x.origin === 'https://moreskosh.pages.dev' && !('payload' in x.data)), JSON.stringify(hello.map((x) => x.data)));
      check('（#565 仕様1・5）合図（request LUK 2）に、その章の保存分（entries・比較セット）と観察メモ（その章の分だけ、節順）を返す', !!rep1 && rep1.data.ok === true && JSON.stringify(rep1.data.payload) === JSON.stringify(want) && rep1.data.payload.memos.map((m) => m.v).join() === '3,3,10', JSON.stringify(rep1 && rep1.data.payload).slice(0, 400));
      check('（#565）新約に無い章（LUK 99）の合図には、中身なしで ok:false を返す', !!rep2 && rep2.data.ok === false && !rep2.data.payload, JSON.stringify(rep2 && rep2.data));
      // 形の違う合図（source・proto 違い）には応じない
      const g2 = await bp.evaluate(async () => {
        const got = []; const on = (e) => { if (e.data && e.data.source === 'moreskosh-ext') got.push(e.data); };
        window.addEventListener('message', on);
        window.postMessage({ source: 'someone', proto: 1, type: 'request', id: 'x1', book: 'LUK', chapter: 2 }, location.origin);
        window.postMessage({ source: 'moreskosh-prep', proto: 2, type: 'request', id: 'x2', book: 'LUK', chapter: 2 }, location.origin);
        await new Promise((r) => setTimeout(r, 1000)); window.removeEventListener('message', on); return got;
      });
      check('（#565）合図の形（source・proto）が違えば応じない', g2.length === 0, JSON.stringify(g2));
      // 他のオリジンの iframe（同じページの中）からの合図には応じない
      const g3 = await bp.evaluate(async () => {
        const got = []; const on = (e) => { if (e.data && e.data.source === 'moreskosh-ext') got.push(e.data); };
        window.addEventListener('message', on);
        const f = document.createElement('iframe'); f.src = 'https://evil.example/frame'; document.body.append(f);
        await new Promise((r) => setTimeout(r, 2000)); window.removeEventListener('message', on); return got;
      });
      check('（#565 守る線）他のオリジン（iframe の evil.example）からの合図には応じない（返事が出ない）', g3.length === 0, JSON.stringify(g3));
      // SPA で /prep 以外へパスが変わったら応じない
      await bp.evaluate(() => history.pushState(null, '', '/ja/'));
      const g4 = await talk(bp, [{ id: 'r4', book: 'LUK', chapter: 2 }]);
      check('（#565 守る線）同じオリジンでも /prep 以外のパスになったら応じない', g4.length === 0, JSON.stringify(g4.map((x) => x.data.type)));
      await bp.close();
      // /prep 以外のページ（moreskosh の読書画面）・他のサイトでは応じない
      const np = await ctx.newPage();
      await np.goto('https://moreskosh.pages.dev/ja/LUK/2');
      await np.waitForTimeout(500);
      const g5 = await talk(np, [{ id: 'r5', book: 'LUK', chapter: 2 }]);
      await np.goto('https://evil.example/prep/compare');
      await np.waitForTimeout(500);
      const g6 = await talk(np, [{ id: 'r6', book: 'LUK', chapter: 2 }]);
      check('（#565 守る線）moreskosh の /prep 以外のページ・他のサイトの /prep 風のページでは、合図に応じない', g5.length === 0 && g6.length === 0, JSON.stringify({ g5: g5.length, g6: g6.length }));
      // プレビュー（*.moreskosh.pages.dev の /prep）では応じる
      await np.goto(`${PREVIEW}/prep/compare?ref=LUK.2.1`);
      await np.waitForTimeout(500);
      const g7 = await talk(np, [{ id: 'r7', book: 'LUK', chapter: 2 }]);
      const rep7 = g7.find((x) => x.data.type === 'reply');
      check('（#565）プレビュー（pr-565.moreskosh.pages.dev/prep）でも同じ返事を返す（パネルは出さず、橋渡しだけ）', !!rep7 && JSON.stringify(rep7.data.payload) === JSON.stringify(want) && rep7.origin === PREVIEW && !(await np.evaluate(() => !!document.querySelector('#gva2-root'))), '');
      await np.close();
      const brSrc = fs.readFileSync(path.join(EXT, 'bridge.js'), 'utf8');
      check('（#565 守る線・コード確認）bridge.js：返事の宛先は location.origin だけ（"*" を使わない）、同じウィンドウ・同じオリジン・許可ページの確認がある、通信（fetch 等）が無い',
        /window\.postMessage\([^)]*location\.origin\)/.test(brSrc) && !/postMessage\([^)]*["']\*["']/.test(brSrc) && /e\.source !== window \|\| e\.origin !== location\.origin/.test(brSrc) && /bridgeAllowed\(location\.origin, location\.pathname\)/.test(brSrc) && !/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket)\s*\(/.test(brSrc + fs.readFileSync(path.join(EXT, 'transfer.js'), 'utf8')), '');

      /* 書き出し・読み込み（本人のときだけ。選択画面） */
      const openHubX = async () => {
        await sw.evaluate(() => chrome.storage.sync.set({ gva2_ui: { dock: false, visible: true, ref: { book: 'LUK', chapter: 2, verse: 1 } } }));
        const pg = await ctx.newPage();
        pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message));
        await pg.goto('https://prs.app/ja/bible/luk.2.jdb');
        await pg.waitForFunction(() => document.querySelector('#gva2-root')?.shadowRoot.querySelector('.hub-ref')?.textContent, null, { timeout: 20000 });
        await pg.waitForTimeout(400);
        return pg;
      };
      const xferShown = (pg) => pg.evaluate(() => { const x = document.querySelector('#gva2-root').shadowRoot.querySelector('.xfer'); return !!x && !x.hidden && getComputedStyle(x).display !== 'none' && x.querySelectorAll('button').length > 0; });
      await setOwner(false);
      const xp0 = await openHubX();
      check('（#565）本人のアカウントでなければ、書き出し・読み込みの欄は出ない', !(await xferShown(xp0)), '');
      await xp0.close();
      await setOwner(true);
      const xp = await openHubX();
      check('（#565）本人のアカウントなら、選択画面に「訳文の書き出し・読み込み」が出る', await xferShown(xp), '');
      const dl = async (act) => {
        const [d] = await Promise.all([xp.waitForEvent('download', { timeout: 10000 }), xp.locator(`${R2} [data-act="${act}"]`).click()]);
        const f = await d.path();
        return { name: d.suggestedFilename(), json: JSON.parse(fs.readFileSync(f, 'utf8')) };
      };
      const today = new Date().toISOString().slice(0, 10);
      const dCh = await dl('xfer-ch');
      check('（#565 仕様3）「この章を書き出す」で、この章（LUK 2）の保存分が JSON ファイルになる（format・version・scope・texts）', dCh.name === `moreskosh-texts-LUK.2-${today}.json` && dCh.json.format === 'moreskosh-texts' && dCh.json.version === 1 && dCh.json.scope === 'chapter' && JSON.stringify(dCh.json.texts) === JSON.stringify({ 'LUK.2': X.exportData(SEED, 'LUK.2').texts['LUK.2'] }), dCh.name);
      const dAll = await dl('xfer-all');
      check('（#565 仕様3）「全部を書き出す」で、全箇所（LUK 2・ROM 1）が入る', dAll.name === `moreskosh-texts-all-${today}.json` && dAll.json.scope === 'all' && Object.keys(dAll.json.texts).join() === 'LUK.2,ROM.1', Object.keys(dAll.json.texts).join());
      const allFile = path.join(os.tmpdir(), `gva2-export-${process.pid}.json`);
      fs.writeFileSync(allFile, JSON.stringify(dAll.json));
      // 往復：保存分を消してから、ファイル選択で読み込む → 元と一致
      await sw.evaluate(() => chrome.storage.local.remove('gva2_texts'));
      await xp.locator(`${R2} .xfer-file`).setInputFiles(allFile);
      await xp.waitForFunction(() => /読み込みました/.test(document.querySelector('#gva2-root').shadowRoot.querySelector('.xfer').textContent), null, { timeout: 5000 });
      const back = await sw.evaluate(async () => (await chrome.storage.local.get('gva2_texts')).gva2_texts);
      check('（#565 仕様4・検証）書き出し→読み込み（ファイル選択）の往復で、保存分の内容が元と一致する', JSON.stringify(back) === JSON.stringify(dAll.json.texts) && JSON.stringify(back['LUK.2'].entries) === JSON.stringify(SEED['LUK.2'].entries.map((e) => ({ label: e.label, verses: Object.fromEntries(Object.entries(e.verses).map(([k, v]) => [String(k), v])) }))) && JSON.stringify(back['LUK.2'].set) === JSON.stringify(SEED['LUK.2'].set), JSON.stringify(back).slice(0, 300));
      // 重なり：同じ訳名で本文が違う → 選ばせる（別名／上書き／やめる）
      const changed = JSON.parse(JSON.stringify(dAll.json));
      changed.texts['LUK.2'].entries[0].verses['1'] = '別の端末で直した本文';
      changed.texts['LUK.2'].entries[0].verses['5'] = '別の端末で足した節';
      const pasteIn = async (text) => {
        const open = await xp.evaluate(() => !!document.querySelector('#gva2-root').shadowRoot.querySelector('.xfer-paste'));
        if (!open) await xp.locator(`${R2} [data-act="xfer-paste"]`).click();
        await xp.locator(`${R2} .xfer-paste`).fill(text);
        await xp.locator(`${R2} [data-act="xfer-paste-go"]`).click();
        await xp.waitForTimeout(300);
      };
      const xmsg = () => xp.evaluate(() => document.querySelector('#gva2-root').shadowRoot.querySelector('.xfer').textContent);
      const texts = () => sw.evaluate(async () => (await chrome.storage.local.get('gva2_texts')).gva2_texts);
      await pasteIn(JSON.stringify(changed));
      const askT = await xmsg();
      const before = JSON.stringify(await texts());
      check('（#565 仕様4）貼り付けで読み込める。同じ訳名で本文が違うものがあれば、取り込む前に本人に選ばせる（上書き／別名／やめる）。この時点では何も変えない', /訳名が同じで本文が違うものが 1件/.test(askT) && /ルカ 2章「新改訳2017」/.test(askT) && (await xp.locator(`${R2} [data-act="xfer-over"]`).count()) === 1 && (await xp.locator(`${R2} [data-act="xfer-rename"]`).count()) === 1 && before === JSON.stringify(back), askT.slice(0, 200));
      await xp.locator(`${R2} [data-act="xfer-cancel"]`).click(); await xp.waitForTimeout(200);
      check('（#565）「やめる」なら何も変えない', JSON.stringify(await texts()) === before, '');
      await pasteIn(JSON.stringify(changed));
      await xp.locator(`${R2} [data-act="xfer-rename"]`).click(); await xp.waitForTimeout(300);
      const rn = (await texts())['LUK.2'];
      check('（#565 仕様4）「別名で加える」：元の訳はそのまま、「新改訳2017（読み込み）」として加わり、比較セットの末尾に入る', JSON.stringify(rn.entries.find((e) => e.label === '新改訳2017').verses) === JSON.stringify({ 1: 'ルカ2の1の本文', 3: 'ルカ2の3の本文' }) && JSON.stringify(rn.entries.find((e) => e.label === '新改訳2017（読み込み）').verses) === JSON.stringify(changed.texts['LUK.2'].entries[0].verses) && rn.set[rn.set.length - 1] === '新改訳2017（読み込み）', JSON.stringify(rn).slice(0, 300));
      await pasteIn(JSON.stringify(changed));
      await xp.locator(`${R2} [data-act="xfer-over"]`).click(); await xp.waitForTimeout(300);
      const ov = (await texts())['LUK.2'];
      check('（#565 仕様4）「上書きする」：読み込んだ節で上書きし、読み込みに無い節は残す', JSON.stringify(ov.entries.find((e) => e.label === '新改訳2017').verses) === JSON.stringify({ 1: '別の端末で直した本文', 3: 'ルカ2の3の本文', 5: '別の端末で足した節' }), JSON.stringify(ov.entries[0]));
      // 形が違う → エラーにして取り込まない
      const snap = JSON.stringify(await texts());
      const badCases = [['JSON でない', 'これは JSON ではない'], ['format 違い', JSON.stringify({ ...changed, format: 'other' })], ['version 違い', JSON.stringify({ ...changed, version: 2 })], ['新約に無い章', JSON.stringify({ format: 'moreskosh-texts', version: 1, texts: { 'LUK.25': { entries: [], set: [] } } })], ['節が文字列でない', JSON.stringify({ format: 'moreskosh-texts', version: 1, texts: { 'LUK.2': { entries: [{ label: 'A', verses: { 1: 5 } }], set: [] } } })], ['/prep の compare_texts_v2 をそのまま', JSON.stringify(SEED)]];
      const badRes = [];
      for (const [name, txt] of badCases) { await pasteIn(txt); badRes.push([name, /形式が違うため取り込みませんでした/.test(await xmsg())]); }
      check('（#565 仕様4）形式が違えばエラーにして取り込まない（JSON でない・format／version 違い・新約に無い章・節の値が文字列でない・包みのない形）。保存分は変わらない', badRes.every((x) => x[1]) && JSON.stringify(await texts()) === snap, JSON.stringify(badRes));
      check('（#565）確認でページ側にエラーなし', !xp.errs.length, xp.errs.join(' | '));
      await xp.screenshot({ path: path.join(os.tmpdir(), 'gva2-xfer.png') });
      await xp.close();
      fs.rmSync(allFile, { force: true });
      await setOwner(false);
      await sw.evaluate(async (keys) => { await chrome.storage.local.remove('gva2_texts'); const st = GVA2Store.create({ sync: chrome.storage.sync, local: chrome.storage.local }); for (const k of keys) await st.saveMemo(k, ''); }, Object.keys(MEMOS));
      await ctx.unroute(`${PREVIEW}/**`).catch(() => {});
      await ctx.unroute('https://evil.example/**').catch(() => {});
    }

    /* #585. 取り込み訳名ラベルの短縮（版名だけにする） */
    {
      const IF = require('./import-fixtures.cjs');
      const v2Src = fs.readFileSync(path.join(EXT, 'books.js'), 'utf8') + '\n' + fs.readFileSync(path.join(EXT, 'importer.js'), 'utf8');
      const sites = { prs: IF.pages.prs, yv: IF.pages.yv, yvJa: IF.extra.yvJa, bg: IF.pages.bg };
      const got = {};
      for (const [k, def] of Object.entries(sites)) {
        const match = (u) => u.href === def.url;
        await ctx.route(match, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: def.html() }));
        const pg = await ctx.newPage();
        await pg.goto(def.url);
        got[k] = await pg.evaluate((src) => { (0, eval)(src); const I = globalThis.GVA2Import; const res = I.extractRange(I.importSiteOf(location.hostname), { book: 'LUK', chapter: 2 }, 1, 3); return { version: res.version, label: I.importLabel(res), det: I.detectLabel(I.importText(res)) }; }, v2Src);
        await pg.close();
        await ctx.unroute(match).catch(() => {});
      }
      const want585 = { prs: '新改訳2017', yv: '新共同訳', yvJa: '新共同訳', bg: 'NIV' };
      check('（#585 仕様1）3サイト（PRS・YouVersion〔英語／日本語タイトル〕・BibleGateway）の取り込みラベルが版名だけになる（「新共同訳 聖書 - 聖書アプリ」→「新共同訳」）',
        Object.keys(want585).every((k) => got[k].version === want585[k] && got[k].det && got[k].det.name === want585[k] && !/聖書アプリ|Bible App/.test(got[k].label)), JSON.stringify(got));

      const vm = require('vm');
      const sb = {}; sb.globalThis = sb; vm.createContext(sb);
      for (const f of ['books.js', 'importer.js', 'transfer.js']) vm.runInContext(fs.readFileSync(path.join(EXT, f), 'utf8'), sb, { filename: f });
      const I = sb.GVA2Import, T = sb.GVA2Transfer;
      const sv = I.shortVersionName;
      const cases = [['新共同訳 聖書 - 聖書アプリ', '新共同訳'], ['新共同訳 Bible - Bible App', '新共同訳'], ['新改訳2017', '新改訳2017'], ['NIV', 'NIV'], ['自分の訳（改訂中）', '自分の訳（改訂中）'], ['聖書 - 聖書アプリ', '聖書']];
      check('（#585）短縮の規則：サイト名の接尾辞と末尾の「聖書」「Bible」だけを落とし、既に短い名前・利用者の付けた括弧つきの名前は変えない', cases.every(([a, b]) => sv(a) === b), JSON.stringify(cases.map(([a]) => sv(a))));

      const LONG = '新共同訳 聖書 - 聖書アプリ';
      const stored = { 'LUK.2': { entries: [{ label: LONG, verses: { 1: 'あ', 2: 'い' } }, { label: '新改訳2017', verses: { 1: 'う' } }], set: [LONG, '新改訳2017'] } };
      const ch = I.chapterOf(stored, 'LUK.2');
      check('（#585 仕様2）保存済みの長いラベルが短く表示され、節の対応・比較セットの順がそのまま残る', JSON.stringify(ch.set) === JSON.stringify(['新共同訳', '新改訳2017']) && ch.entries[0].label === '新共同訳' && JSON.stringify(ch.entries[0].verses) === JSON.stringify({ 1: 'あ', 2: 'い' }) && JSON.stringify(I.rowsFor(ch).map((r) => r.label)) === JSON.stringify(['新共同訳', '新改訳2017']), JSON.stringify(ch));
      const both = { 'LUK.2': { entries: [{ label: LONG, verses: { 1: 'あ' } }, { label: '新共同訳', verses: { 1: 'X', 3: 'さ' } }], set: [LONG, '新共同訳'] } };
      const bc = I.chapterOf(both, 'LUK.2');
      check('（#585 仕様2）長い形と短い形が両方保存されていても、1つにまとまり（先の節を優先・無い節は補う）、比較セットから外れない', bc.entries.length === 1 && JSON.stringify(bc.entries[0].verses) === JSON.stringify({ 1: 'あ', 3: 'さ' }) && JSON.stringify(bc.set) === JSON.stringify(['新共同訳']), JSON.stringify(bc));
      // 取り込み・操作で書き戻しても壊れない（短い形で保存され、同じ訳名への再取り込みが同じ訳に入る）
      const ch2 = I.chapterOf(stored, 'LUK.2');
      I.addResult(ch2, '新共同訳', [{ v: 3, text: 'え' }]);
      const back = I.putChapter(stored, 'LUK.2', ch2);
      const e0 = back['LUK.2'].entries.find((e) => e.label === '新共同訳');
      check('（#585 仕様2・4）短い訳名で再取り込みすると、保存済みの長い名前の分に節が加わる（別の訳として増えない）。書き戻しは短い形', back['LUK.2'].entries.length === 2 && JSON.stringify(e0 && e0.verses) === JSON.stringify({ 1: 'あ', 2: 'い', 3: 'え' }) && JSON.stringify(back['LUK.2'].set) === JSON.stringify(['新共同訳', '新改訳2017']), JSON.stringify(back));
      const pl = T.bridgePayload(stored, {}, 'LUK', 2);
      check('（#585 仕様3）/prep への橋渡しの応答ラベルが短い（entries・set とも）', pl.entries.map((e) => e.label).join() === '新共同訳,新改訳2017' && pl.set.join() === '新共同訳,新改訳2017', JSON.stringify(pl));
      const cf = T.conflictsOf(stored, { 'LUK.2': { entries: [{ label: LONG, verses: { 1: '違う本文' } }], set: [] } });
      check('（#585 仕様4）端末間の読み込みでも、長い形と短い形は同じ訳として重なり判定される', cf.length === 1 && cf[0].label === '新共同訳', JSON.stringify(cf));
    }

    const mk = fs.readFileSync(path.join(EXT, 'content.js'), 'utf8');
    check('bible.com へはリンクを作るだけ：content.js に fetch／XMLHttpRequest／sendBeacon が無い', !/\b(fetch|XMLHttpRequest|sendBeacon)\s*\(/.test(mk), '');
  }

  if (timings.length) {
    const luk = timings.filter((t) => t.path === '/bible_data/nt/LUK/2.json');
    console.log(`取得の実測（本番）：${timings.length} 回、LUK 2 = ${luk.map((t) => `${t.status} ${t.ms}ms ${t.bytes}B(展開後)`).join(', ')}`);
  }
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} PASS${MOCK ? '（MOCK）' : '（本番データ）'}`);
  await ctx.unrouteAll({ behavior: 'ignoreErrors' });
  await ctx.close();
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
