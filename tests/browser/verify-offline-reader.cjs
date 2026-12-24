#!/usr/bin/env node
/**
 * verify-offline-reader.cjs — オフライン化の土台（ルートの Service Worker）とリーダーのオフライン対応（キュー #553）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（tests/browser/lib/pdf-static-server.cjs）、その手前に sw.js の版だけを
 * 差し替えられる中継を置いて（版上げの確認用）、ヘッドレス Chromium で確かめる。オフラインは Playwright の setOffline（機内モード相当）。
 *   A. 静的：sw.js の版・バケツ名、シェルの一覧と index.html の読み込みの一致、登録は offline.js の1か所（読み込みは index.html だけ）、
 *      /sw.js の Cache-Control: no-cache、UI 辞書（en/es/sv）に接続が必要な旨の文言
 *   B. オンラインで章を開く：SW が制御、3つのバケツ、開いた章が text に、全体データが dict に、利用者の記録（opened、owner=user）
 *   C. オフライン：同じ章を開き直すとリーダーが起動して読める（PC・モバイル・英語 UI）。開いていない章は接続が必要な旨
 *      （直接開く＝boot.js の経路、リーダー内の章移動＝panel-pages.js の経路）
 *   D. 版上げ：APP_VERSION を上げた sw.js に更新すると、旧い app-shell が消えて新しい版に切り替わる。
 *      activate は自分のバケツの旧版だけを消し、prep-* や他のキャッシュ・利用者の記録には触らない
 *   E. 範囲外に介入しない：検索・/prep の画面とその取得はキャッシュしない。検索はオフラインで開けない（部分的な結果を出さない）
 *   F. オンラインの表示は SW の有無で変わらない（本文の DOM テキストが一致）
 *
 * 実行：node tests/browser/verify-offline-reader.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');

const results = [];
const T0 = Date.now();
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  [${((Date.now() - T0) / 1000).toFixed(0)}s] ${name}${detail ? '  — ' + detail : ''}`); };

const SW_SRC = fs.readFileSync(path.join(PUB, 'sw.js'), 'utf8');
const num = (re) => Number((SW_SRC.match(re) || [])[1]);
const V = { app: num(/const APP_VERSION = (\d+);/), text: num(/const TEXT_VERSION = (\d+);/), dict: num(/const DICT_VERSION = (\d+);/) };
const KEYS = [`app-dict-v${V.dict}`, `app-shell-v${V.app}`, `app-text-v${V.text}`];

/* 版上げの確認用：/sw.js だけ差し替えられる中継（それ以外は本番再現の静的配信へ） */
let swOverride = null;
function relay(upstreamPort) {
  const srv = http.createServer((req, res) => {
    if (swOverride && new URL(req.url, 'http://x').pathname === '/sw.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(swOverride);
      return;
    }
    const up = http.request({ host: '127.0.0.1', port: upstreamPort, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(up);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

const PC = { width: 1280, height: 900 };
const SP = { width: 390, height: 844 };

(async () => {
  /* ───── A. 静的 ───── */
  {
    check('A sw.js の版は整数の定数、バケツは app-shell-v・app-text-v・app-dict-v', V.app >= 1 && V.text >= 1 && V.dict >= 1
      && /shell: 'app-shell-v', text: 'app-text-v', dict: 'app-dict-v'/.test(SW_SRC), JSON.stringify(V));
    const html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
    const assets = [...html.matchAll(/<(?:link rel="stylesheet" href|script src)="([^"]+)"/g)].map((m) => m[1].replace(/^\.\.\//, '/'));
    const manifest = JSON.parse(fs.readFileSync(path.join(PUB, 'manifest.webmanifest'), 'utf8'));
    const icons = manifest.icons.map((i) => i.src).filter((s) => s !== '/favicon.svg');
    const i18n = fs.readdirSync(path.join(PUB, 'assets/i18n')).filter((f) => f.endsWith('.json')).sort().map((f) => '/assets/i18n/' + f);
    const want = ['/', '/favicon.svg', '/apple-touch-icon.png', '/manifest.webmanifest', ...icons, ...assets, ...i18n];
    const shell = [...SW_SRC.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/(ENTRY|'([^']+)')/g)].map((m) => (m[1] === 'ENTRY' ? '/' : m[2]));
    const diff = want.filter((u) => !shell.includes(u)).concat(shell.filter((u) => !want.includes(u)));
    check('A シェルの一覧＝入口・アイコン・マニフェスト＋index.html の CSS・JS（同じ並び）＋UI 辞書', JSON.stringify(shell) === JSON.stringify(want)
      && shell.slice(1).every((u) => fs.existsSync(path.join(PUB, u))), `${shell.length}件 差=${diff.join(' ') || 'なし'}`);
    const regs = [];
    const walk = (d) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (f.isDirectory()) { if (!['bible_data', 'translations', 'node_modules', 'data', 'fonts', 'prep'].includes(f.name)) walk(p); continue; }
        if (/\.(html|js)$/.test(f.name) && /serviceWorker\.register\('\/sw\.js'/.test(fs.readFileSync(p, 'utf8'))) regs.push(path.relative(PUB, p));
      }
    };
    walk(PUB);
    const loaders = fs.readdirSync(PUB).filter((f) => f.endsWith('.html') && fs.readFileSync(path.join(PUB, f), 'utf8').includes('app/ui/offline.js'));
    check('A ルート SW の登録は app/ui/offline.js の1か所（scope=/）で、読み込むのは index.html だけ', JSON.stringify(regs) === '["app/ui/offline.js"]'
      && JSON.stringify(loaders) === '["index.html"]' && /register\('\/sw\.js', \{ scope: '\/' \}\)/.test(fs.readFileSync(path.join(PUB, 'app/ui/offline.js'), 'utf8')), `登録=${regs} 読み込み=${loaders}`);
    const dicts = ['en', 'es', 'sv'].map((l) => JSON.parse(fs.readFileSync(path.join(PUB, `assets/i18n/${l}.json`), 'utf8'))['ui.offlineChapter']);
    check('A UI 辞書（en・es・sv）に「接続が必要」の文言（ja は offline.js の既定文）', dicts.every((t) => typeof t === 'string' && t.length > 20), dicts.map((t) => (t || '').slice(0, 24)).join(' / '));
  }

  const st = await serve();
  const rl = await relay(st.address().port);
  const base = `http://127.0.0.1:${rl.address().port}`;
  const browser = await chromium.launch();
  {
    const head = await new Promise((res) => http.get(`${base}/sw.js`, (r) => { r.resume(); res(r.headers); }));
    check('A /sw.js は Cache-Control: no-cache で配信（_headers）', head['cache-control'] === 'no-cache' && /javascript/.test(head['content-type'] || ''), `${head['cache-control']} ${head['content-type']}`);
  }

  const textOf = (page) => page.evaluate(() => {
    const a = document.getElementById('bible-text-area');
    return { n: document.querySelectorAll('#bible-text-area .verse-block, #bible-text-area .verse-pair-left, #bible-text-area [data-verse]').length,
      greek: document.querySelectorAll('#bible-text-area .ja-seg, #bible-text-area .dp-word, #bible-text-area .wlv-chip, #bible-text-area .word-card').length, text: a ? a.innerText : '', offline: !!document.querySelector('.offline-chapter-notice') };
  });
  const waitText = (page) => page.waitForFunction(() => {
    const a = document.getElementById('bible-text-area');
    return a && (a.querySelector('.offline-chapter-notice') || /データが見つかりません/.test(a.innerText) || (a.querySelector('.verse-block, .verse-pair-left') && a.style.opacity === '1'));
  }, null, { timeout: 30000 }).catch(() => {});
  const cacheState = (page) => page.evaluate(async () => {
    const keys = (await caches.keys()).sort();
    const list = {};
    for (const k of keys) list[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname);
    const opened = await new Promise((resolve) => {
      const rq = indexedDB.open('moreskosh-user');
      rq.onsuccess = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('opened')) { resolve([]); return; }
        const g = db.transaction('opened').objectStore('opened').getAll();
        g.onsuccess = () => resolve(g.result); g.onerror = () => resolve([]);
      };
      rq.onerror = () => resolve([]);
    });
    return { keys, list, opened };
  });

  /* ───── B〜D：PC ───── */
  let online;
  {
    const ctx = await browser.newContext({ viewport: PC, locale: 'ja-JP' });
    /* 先に他の面の画面で、自分の旧版・他のキャッシュを作っておく（activate で消すもの／残すもの） */
    const pre = await ctx.newPage();
    await pre.goto(base + '/about-ntsdb');
    await pre.evaluate(async () => { for (const k of ['app-shell-v0', 'app-text-v0', 'app-dict-v0', 'prep-shell-v1', 'prep-data-v1', 'other-cache']) await (await caches.open(k)).put('/__marker__', new Response(k)); });
    await pre.close();

    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + '/ROM/1');
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
    await waitText(page);
    await page.waitForTimeout(2000);   /* 初回分の引き渡し（app-cache-urls）を待つ */
    online = await textOf(page);
    const s = await cacheState(page);
    const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/'); return { scope: new URL(r.scope).pathname, script: new URL(r.active.scriptURL).pathname }; });
    check('B SW の登録：/sw.js、scope は /、リーダーを制御', reg.scope === '/' && reg.script === '/sw.js', JSON.stringify(reg));
    check('B 3つのバケツがあり、自分の旧版（app-*-v0）だけが消え、prep-*・他のキャッシュは残る',
      JSON.stringify(s.keys) === JSON.stringify([...KEYS, 'other-cache', 'prep-data-v1', 'prep-shell-v1'].sort()), s.keys.join(','));
    const text = s.list[`app-text-v${V.text}`] || [];
    const dict = s.list[`app-dict-v${V.dict}`] || [];
    const shell = s.list[`app-shell-v${V.app}`] || [];
    check('B シェルが先読みされている（入口 / と index.html の読み込み）', shell.includes('/') && shell.includes('/app/boot.js') && shell.includes('/app/ui/offline.js'), `${shell.length}件`);
    check('B 開いた章（ROM 1）の本文・訳・章ごとのデータが text に入る（初回の表示分も）', text.includes('/bible_data/nt/ROM/1.json') && text.some((u) => /^\/translations\/[^/]+\/ROM\/1\.json$/.test(u)),
      text.filter((u) => /ROM\/1\.json$/.test(u)).join(' '));
    check('B 全体データ（章によらない）が dict に入り、章ごとのデータは入らない', dict.includes('/assets/data/rk-availability.json') && !dict.some((u) => /\/[1-4]?[A-Z]{2,3}\/\d+\.json$/.test(u)), `${dict.length}件`);
    const op = s.opened.find((o) => o.path === '/bible_data/nt/ROM/1.json');
    check('B 利用者の蓄積：開いた章の記録が配信データと別に（IndexedDB moreskosh-user・owner=user）', !!op && op.owner === 'user' && op.bucket === 'text' && op.firstAt > 0, JSON.stringify(op));
    check('B オンラインでエラーなし', !page.errors.length, page.errors.join(' | '));
    const prepKept = await page.evaluate(async () => !!(await (await caches.open('prep-data-v1')).match('/__marker__')));

    /* C. オフラインで同じ章を開き直す */
    await ctx.setOffline(true);
    await page.reload();
    await waitText(page);
    const off = await textOf(page);
    check('C オフラインで開き直してもリーダーが起動し、同じ章が読める（節・語の区切りの数がオンラインと同じ）',
      off.n > 0 && off.n === online.n && off.greek === online.greek && !off.offline && off.text === online.text && off.text.length > 500, `節=${off.n}/${online.n} 語=${off.greek}/${online.greek} 本文一致=${off.text === online.text}（${off.text.length}字）`);
    /* リーダー内の章移動（panel-pages.js の経路）で開いていない章へ */
    const viaApp = await page.evaluate(() => { if (typeof _navTo !== 'function') return false; _navTo('ROM', 2); return true; });
    if (viaApp) await page.waitForFunction(() => document.querySelector('.offline-chapter-notice') || /データが見つかりません/.test(document.getElementById('bible-text-area').innerText), null, { timeout: 20000 }).catch(() => {});
    const mv = await textOf(page);
    check('C オフラインでリーダー内から開いていない章（ROM 2）へ移ると、接続が必要な旨の表示', viaApp && mv.offline && /接続してから開いてください/.test(mv.text), viaApp ? mv.text.slice(0, 80) : '章移動の関数が見つからない');
    /* 直接開く（boot.js の経路） */
    await page.goto(base + '/ROM/3');
    await waitText(page);
    const dr = await textOf(page);
    check('C オフラインで開いていない章（ROM 3）を直接開くと、リーダーは起動して接続が必要な旨の表示（白画面にしない）', dr.offline && /接続してから開いてください/.test(dr.text), dr.text.slice(0, 80));
    check('C オフラインの画面でスクリプトの例外なし', !page.errors.length, page.errors.join(' | '));

    /* E. 範囲外：検索はオフラインで開けない（キャッシュから部分的な画面を出さない） */
    let searchErr = null;
    try { await page.goto(base + '/search'); } catch (e) { searchErr = e.message; }
    check('E オフラインで検索（/search）は開けない（SW が応答しない＝部分的な結果を出さない）', !!searchErr && /ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(searchErr), (searchErr || '開けてしまった').slice(0, 60));
    await ctx.setOffline(false);

    /* E. 範囲外の画面の取得はキャッシュしない */
    const sp = await ctx.newPage();
    await sp.goto(base + '/search?q=%CE%BB%CF%8C%CE%B3%CE%BF%CF%82');
    await sp.waitForTimeout(4000);
    const pp = await ctx.newPage();
    await pp.goto(base + '/prep/mat/5-1-3');
    await pp.waitForTimeout(4000);
    const s2 = await cacheState(sp);
    const all = Object.entries(s2.list).filter(([k]) => /^app-/.test(k)).flatMap(([, v]) => v);
    const ctrl = { search: await sp.evaluate(() => !!navigator.serviceWorker.controller), prep: await pp.evaluate(() => !!navigator.serviceWorker.controller) };
    check('E 検索・/prep の画面とその取得はキャッシュしない（検索の索引・/prep で開いた MAT 5 が入らない）',
      !all.some((u) => /^\/(search|prep|search-tool|search-index|syntax-index)/.test(u) || /MAT\/5\.json$/.test(u) || /search-(concepts|patterns)\.json$/.test(u)) && prepKept,
      `制御=${JSON.stringify(ctrl)} app-* 内の件数=${all.length}`);
    await sp.close(); await pp.close();

    /* D. 版上げ：APP_VERSION を1つ上げた sw.js へ更新（オンラインでリーダーを開いた状態から） */
    await page.goto(base + '/ROM/1');
    await waitText(page);
    /* 版上げの直前にあるキャッシュ。旧シェル以外は全部残るはず。/prep のキャッシュ名は E で開いた /prep の SW の現行版になる
       （冒頭の目印 prep-shell-v1 は、SHELL_VERSION が 1 でなければ /prep の SW 自身が旧版として消すので、名前を固定して期待しない） */
    const before = (await cacheState(page)).keys.filter((k) => k !== `app-shell-v${V.app}`);
    const next = V.app + 1;
    swOverride = SW_SRC.replace(/const APP_VERSION = \d+;/, `const APP_VERSION = ${next};`);
    const up = await page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration('/');
      const changed = new Promise((res) => navigator.serviceWorker.addEventListener('controllerchange', () => res(true), { once: true }));
      await r.update();
      return Promise.race([changed, new Promise((res) => setTimeout(() => res(false), 20000))]);
    });
    await page.waitForTimeout(1000);
    const s3 = await cacheState(page);
    const shellNext = s3.list[`app-shell-v${next}`] || [];
    check(`D 版上げ（APP_VERSION ${V.app}→${next}）：新しい SW に切り替わり、app-shell-v${V.app} が消えて v${next} を先読み。text・dict・prep-*・他のキャッシュ・利用者の記録は残る`,
      up && !s3.keys.includes(`app-shell-v${V.app}`) && shellNext.includes('/') && shellNext.includes('/app/boot.js')
      && s3.keys.includes(`app-text-v${V.text}`) && s3.keys.includes(`app-dict-v${V.dict}`)
      && before.some((k) => k.startsWith('prep-shell-v')) && before.includes('other-cache') && before.every((k) => s3.keys.includes(k)) && s3.opened.length > 0,
      `切替=${up} 直前=${before.join(',')} キャッシュ=${s3.keys.join(',')}`);
    swOverride = null;
    await ctx.close();
  }

  /* ───── C. モバイル幅・英語 UI でもオフラインで読める ───── */
  for (const [label, vp, url] of [['モバイル（390px）', SP, '/JHN/3'], ['英語 UI（/en/JHN/3）', PC, '/en/JHN/3']]) {
    const ctx = await browser.newContext({ viewport: vp, locale: 'ja-JP' });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + url);
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
    await waitText(page);
    await page.waitForTimeout(2000);
    const on = await textOf(page);
    const lang = await page.evaluate(() => (window.I18N && window.I18N.lang) || document.documentElement.lang);
    await ctx.setOffline(true);
    await page.reload();
    await waitText(page);
    const off = await textOf(page);
    const lang2 = await page.evaluate(() => (window.I18N && window.I18N.lang) || document.documentElement.lang);
    check(`C ${label}：オフラインで開き直しても同じ章が読める（UI 言語も同じ）`, off.n > 0 && off.n === on.n && off.text === on.text && lang === lang2 && !page.errors.length,
      `節=${off.n}/${on.n} 言語=${lang}/${lang2} エラー=${page.errors.join('|')}`);
    if (url.startsWith('/en/')) {
      await page.goto(base + '/en/JHN/4');
      await waitText(page);
      const m = await textOf(page);
      check('C 英語 UI：開いていない章は英語で接続が必要な旨', m.offline && /Please connect/.test(m.text), m.text.slice(0, 80));
    }
    await ctx.close();
  }

  /* ───── F. オンラインの表示は SW の有無で変わらない ───── */
  {
    const a = await browser.newContext({ viewport: PC, locale: 'ja-JP', serviceWorkers: 'block' });
    const pa = await a.newPage();
    await pa.goto(base + '/EPH/1');
    await waitText(pa);
    const noSw = await textOf(pa);
    const b = await browser.newContext({ viewport: PC, locale: 'ja-JP' });
    const pb = await b.newPage();
    await pb.goto(base + '/EPH/1');
    await pb.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
    await pb.reload();   /* 2回目は SW 経由で全取得 */
    await waitText(pb);
    const withSw = await textOf(pb);
    const ctrl = await pb.evaluate(() => !!navigator.serviceWorker.controller);
    check('F オンラインの本文表示は SW の有無で同じ（EPH 1、SW 経由の取得でも DOM テキストが一致）', ctrl && noSw.n > 0 && noSw.text === withSw.text && noSw.greek === withSw.greek, `節=${withSw.n}/${noSw.n} 語=${withSw.greek}/${noSw.greek}`);
    await a.close(); await b.close();
  }

  await browser.close();
  rl.close(); st.close();
  const fail = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fail.length}/${results.length} PASS`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
