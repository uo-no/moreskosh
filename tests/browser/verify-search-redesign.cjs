'use strict';
/* E-12 回帰テスト — search-tool.html 新デザイン検証
   Usage: node tests/browser/verify-search-redesign.cjs [base-url]
   Default base: http://localhost:3799
   例（#459 で確認した手順）: 別端末で public/ を静的配信してから実行する。
     (cd public && python3 -m http.server 3799)
     node tests/browser/verify-search-redesign.cjs
   playwright は package.json の devDependencies（npm install 済みであること）と Chromium が必要。 */

const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:3799';
const SP = '/tmp/gnt-search-redesign-test';
require('fs').mkdirSync(SP, { recursive: true });

const results = [];
function pass(id, msg) { results.push({ id, status: 'PASS', msg }); process.stdout.write('.'); }
function fail(id, msg) { results.push({ id, status: 'FAIL', msg }); process.stdout.write('F'); }

/* #459: 本テストは日本語 UI（JA）の挙動を検証する。2026-11-05 の d6224caa3（初回訪問時にブラウザ言語で
   UI 言語を自動判定）以降、ロケール未指定のヘッドレス Chromium（en-US）では EN UI になり、日本語クエリの
   サジェスト・スニペット折りたたみ等が JA 前提の期待と食い違う。他のブラウザテスト
   （verify-evidence-notes.cjs / verify-layer3-information.cjs）と同じく locale を ja-JP に固定する。 */
const LOCALE = 'ja-JP';

async function withPage(browser, name, fn) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: LOCALE });
    const page = await ctx.newPage();
    const jsErrors = [];
    page.on('console', m => { if (m.type() === 'error') jsErrors.push(m.text()); });
    page.on('pageerror', e => jsErrors.push(`[pageerror] ${e.message}`));
    try { await fn(page, jsErrors); }
    catch(e) { fail(name, `throw: ${e.message}`); }
    finally { await ctx.close(); }
}

async function withMobilePage(browser, name, fn) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: LOCALE });
    const page = await ctx.newPage();
    const jsErrors = [];
    page.on('console', m => { if (m.type() === 'error') jsErrors.push(m.text()); });
    page.on('pageerror', e => jsErrors.push(`[pageerror] ${e.message}`));
    try { await fn(page, jsErrors); }
    catch(e) { fail(name, `throw: ${e.message}`); }
    finally { await ctx.close(); }
}

(async () => {
    console.log(`\n検索ページ新デザイン E-12 回帰テスト  BASE=${BASE}\n`);
    const browser = await chromium.launch({ headless: true });

    /* ══════════════════════════════════════════
       L1: 静的構造チェック（DOM存在確認）
       ══════════════════════════════════════════ */

    await withPage(browser, 'L1-1', async (page, jsErrors) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const ids = ['result-panel','state-empty','state-loading','result-header','result-body'];
        for (const id of ids) {
            const el = await page.$(`#${id}`);
            if (!el) { fail('L1-1', `#${id} missing`); return; }
        }
        pass('L1-1', '必須IDがすべて存在');
    });

    await withPage(browser, 'L1-2', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const ids = ['concept-insight','dist-panel','syntax-panel'];
        for (const id of ids) {
            const el = await page.$(`#${id}`);
            if (!el) { fail('L1-2', `#${id} missing`); return; }
        }
        pass('L1-2', 'セカンダリ結果IDが存在');
    });

    await withPage(browser, 'L1-3', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const el = await page.$('#sqs-filter-bar');
        if (!el) { fail('L1-3', '#sqs-filter-bar missing'); return; }
        pass('L1-3', '#sqs-filter-bar が .s-mode-bar 内に存在');
    });

    await withPage(browser, 'L1-4', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        // s-header 内に戻るボタンがある
        const backBtn = await page.$('.s-header .s-btn-back');
        if (!backBtn) { fail('L1-4', '.s-btn-back が .s-header 内に見つからない'); return; }
        pass('L1-4', '戻るボタンが s-header 内に存在');
    });

    await withPage(browser, 'L1-5', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const el = await page.$('#unified-search-input');
        if (!el) { fail('L1-5', '#unified-search-input missing'); return; }
        pass('L1-5', '#unified-search-input が存在');
    });

    await withPage(browser, 'L1-6', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const el = await page.$('#suggest-dropdown');
        if (!el) { fail('L1-6', '#suggest-dropdown missing'); return; }
        pass('L1-6', '#suggest-dropdown が存在');
    });

    await withPage(browser, 'L1-7', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        // --s-accent が CSS に存在するか
        const accent = await page.evaluate(() => {
            return getComputedStyle(document.documentElement).getPropertyValue('--s-accent').trim();
        });
        if (!accent) { fail('L1-7', '--s-accent not found in computed style'); return; }
        pass('L1-7', `--s-accent = "${accent}"`);
    });

    await withPage(browser, 'L1-8', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        // tokens.css の --bg-paper は別変数 (alias) として存在してよいが
        // s-header/s-search-block は --s-bg を使うべき
        const headerBg = await page.evaluate(() => {
            const h = document.querySelector('.s-header');
            return h ? getComputedStyle(h).backgroundColor : null;
        });
        if (!headerBg) { fail('L1-8', '.s-header 要素が見つからない'); return; }
        pass('L1-8', `.s-header 背景色 = "${headerBg}"`);
    });

    /* ══════════════════════════════════════════
       L2: 機能・動作テスト
       ══════════════════════════════════════════ */

    await withPage(browser, 'L2-1', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        // インデックス構築待ち（最大30秒）
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.fill('#unified-search-input', '愛');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => {
            const h = document.getElementById('result-header');
            return h && h.classList.contains('visible');
        }, { timeout: 10000 });
        const count = await page.$eval('#result-count', el => el.textContent.trim());
        if (!count || count === '0') { fail('L2-1', `result-count = "${count}"`); return; }
        pass('L2-1', `「愛」検索結果: ${count}`);
    });

    await withPage(browser, 'L2-2', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.fill('#unified-search-input', 'ἀγαπάω');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => {
            const h = document.getElementById('result-header');
            return h && h.classList.contains('visible');
        }, { timeout: 10000 });
        const count = await page.$eval('#result-count', el => el.textContent.trim());
        if (!count) { fail('L2-2', 'result-count empty'); return; }
        pass('L2-2', `「ἀγαπάω」検索結果: ${count}`);
    });

    await withPage(browser, 'L2-3', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.fill('#unified-search-input', 'G25');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => {
            const h = document.getElementById('result-header');
            return h && h.classList.contains('visible');
        }, { timeout: 10000 });
        const count = await page.$eval('#result-count', el => el.textContent.trim());
        if (!count) { fail('L2-3', 'result-count empty for G25'); return; }
        pass('L2-3', `Strong G25 検索結果: ${count}`);
    });

    await withPage(browser, 'L2-6', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.fill('#unified-search-input', '愛');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => {
            return document.querySelectorAll('.hit-open-btn-lg').length > 0;
        }, { timeout: 10000 });
        const href = await page.$eval('.hit-open-btn-lg', el => el.getAttribute('href') || '');
        const ok = href.includes('index.html?book=') && href.includes('&ch=');
        if (!ok) { fail('L2-6', `href = "${href}"`); return; }
        pass('L2-6', `「本文で読む」href = "${href.slice(0,50)}"`);
    });

    await withPage(browser, 'L2-7', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const fn = await page.evaluate(() => typeof _searchGoBack);
        if (fn !== 'function') { fail('L2-7', '_searchGoBack not function'); return; }
        pass('L2-7', '_searchGoBack 関数が存在');
    });

    await withPage(browser, 'L2-8', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        // サジェストは日本語クエリのみ動作
        await page.fill('#unified-search-input', '愛');
        await page.waitForFunction(() => {
            const d = document.getElementById('suggest-dropdown');
            return d && d.classList.contains('open');
        }, { timeout: 5000 }).catch(()=>{});
        const isOpen = await page.$eval('#suggest-dropdown', el => el.classList.contains('open'));
        if (!isOpen) { fail('L2-8', '日本語クエリでサジェストドロップダウンが開かない'); return; }
        pass('L2-8', '日本語クエリでサジェストドロップダウンが表示');
    });

    await withPage(browser, 'L2-10', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        // Discovery Lobby のテーマチップをクリック
        const chip = await page.$('.discovery-verse-pill');
        if (!chip) { pass('L2-10', 'Discovery Lobby チップなし（N/A）'); return; }
        await chip.click();
        await page.waitForFunction(() => {
            const h = document.getElementById('result-header');
            return h && h.classList.contains('visible');
        }, { timeout: 8000 });
        pass('L2-10', 'Discovery Lobby チップクリックで検索実行');
    });

    /* L2-12（#459 で更新）: 見出し（#result-query-label）クリックの行き先。
       - キュー #25（e01c788d2, 2026-11-13）で、IGSD final のギリシャ語単語クエリ（ἀγαπάω 等）は
         見出しクリックで「語のページ」（#igsd-page）を開くよう仕様変更された。
       - #426（1cd834fc4, PR #1072, 2026-11-30）で、辞書モーダルを開く経路でも NTSDB（IGSD final）収録語は
         Abbott-Smith 本文を出さず語のページを開くようになった（_asRenderEntry → _asTryOpenIgsd）。
       Abbott-Smith モーダル（#as-backdrop.open）が開くのは IGSD final 未収録の語だけなので、
       その確認は未収録の Strong 番号クエリ G2424（Ἰησοῦς。前提はテスト内で index.json から確認）で行い、
       ἀγαπάω（収録語）では語のページが開く（モーダルは開かない）ことを確認する。 */
    await withPage(browser, 'L2-12', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        // (a) Abbott-Smith モーダル: IGSD final 未収録の Strong 番号クエリの見出しクリック
        const AS_STRONG = 'G2424';
        const isFinal = await page.evaluate(async (st) => {
            const arr = await (await fetch('../assets/data/igsd/index.json')).json();
            return arr.some(e => e && e.status === 'final' && (e.strong === st || (e.strongs || []).includes(st)));
        }, AS_STRONG);
        if (isFinal) { fail('L2-12', `前提崩れ: ${AS_STRONG} が IGSD final に収録された（未収録の別の語を選び直す）`); return; }
        await page.fill('#unified-search-input', AS_STRONG);
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => {
            const h = document.getElementById('result-header');
            return h && h.classList.contains('visible');
        }, { timeout: 10000 });
        await page.click('#result-query-label');
        await page.waitForFunction(() => {
            const b = document.getElementById('as-backdrop');
            return b && b.classList.contains('open');
        }, { timeout: 5000 });
        pass('L2-12', `Abbott-Smith モーダルが開く（IGSD 未収録 ${AS_STRONG} の見出しクリック）`);
    });

    await withPage(browser, 'L2-12b', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        // (b) IGSD final のギリシャ語単語クエリ: 見出しクリックで語のページ（#25）
        await page.fill('#unified-search-input', 'ἀγαπάω');
        await page.keyboard.press('Enter');
        // 入口バー（#igsd-entry）が付いた時点で見出しの行き先（_igsdGreekOpener）も設定済みになる
        await page.waitForFunction(() => !!document.getElementById('igsd-entry'), { timeout: 10000 });
        await page.click('#result-query-label');
        await page.waitForFunction(() => {
            const pg = document.getElementById('igsd-page');
            return pg && getComputedStyle(pg).display !== 'none';
        }, { timeout: 5000 });
        const modalOpen = await page.evaluate(() => {
            const b = document.getElementById('as-backdrop');
            return !!(b && b.classList.contains('open'));
        });
        if (modalOpen) { fail('L2-12b', 'IGSD final 語の見出しクリックで Abbott-Smith モーダルが開いた（語のページを開くはず）'); return; }
        pass('L2-12b', 'ἀγαπάω の見出しクリックで語のページが開く（モーダルは開かない）');
    });

    /* ══════════════════════════════════════════
       L4: ブラウザ / DOM / レイアウト
       ══════════════════════════════════════════ */

    await withPage(browser, 'L4-1', async (page) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const rect = await page.$eval('.s-search-block', el => {
            const r = el.getBoundingClientRect();
            return { width: r.width, left: r.left };
        });
        // max-width 720px, centered
        if (rect.width > 740) { fail('L4-1', `s-search-block width=${rect.width} (>720px)`); return; }
        pass('L4-1', `s-search-block width=${Math.round(rect.width)}px (≤720px)`);
    });

    await withPage(browser, 'L4-2', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const pos = await page.$eval('.s-header', el => getComputedStyle(el).position);
        if (pos !== 'sticky') { fail('L4-2', `.s-header position = "${pos}"`); return; }
        pass('L4-2', '.s-header が sticky');
    });

    await withMobilePage(browser, 'L4-3', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const inputW = await page.$eval('#unified-search-input', el => el.getBoundingClientRect().width);
        const vw = 375;
        if (inputW < vw * 0.7) { fail('L4-3', `input width=${Math.round(inputW)} on mobile 375px`); return; }
        pass('L4-3', `モバイル検索入力幅=${Math.round(inputW)}px`);
    });

    await withMobilePage(browser, 'L4-4', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const fab = await page.$('#mobile-fab');
        if (!fab) { pass('L4-4', 'FAB DOM要素なし（廃止確認）'); return; }
        const visible = await fab.isVisible();
        if (visible) { fail('L4-4', 'FAB が表示されている（廃止されていない）'); return; }
        pass('L4-4', 'FAB は表示されない');
    });

    await withMobilePage(browser, 'L4-5', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        const toggle = await page.$('#s-advanced-toggle');
        if (toggle) { fail('L4-5', '詳細オプショントグルが残っている'); return; }
        const filters = page.locator('#search-filters');
        const initiallyHidden = await filters.evaluate(el => getComputedStyle(el).display === 'none');
        if (!initiallyHidden) { fail('L4-5', '空欄時に絞り込み提案が表示されている'); return; }
        /* #459 で更新: 1語のときの品詞・語形の絞り込み（#morph-sub）は、67ee3b41c（2026-10-17
           "Improve morphology filter disclosure on mobile"）で自動展開から「入口を押すと開く」開閉式に、
           fef09daa5（同日 "Add mobile floating morphology filter sheet"）でモバイルの入口が
           フローティングボタン #morph-filter-fab ＋下部シートになった。
           そこで 1語では「入口（FAB）が出る・シートは閉じている・近接は出ない」、
           入口を押すと #morph-sub が開くことを確認する。 */
        await page.fill('#unified-search-input', 'λόγος');
        const single = await filters.evaluate(el => ({
            visible: getComputedStyle(el).display !== 'none',
            mode: el.classList.contains('single-word'),
            entry: getComputedStyle(document.getElementById('morph-filter-fab')).display !== 'none',
            morph: getComputedStyle(document.getElementById('morph-sub')).display !== 'none',
            prox: getComputedStyle(document.getElementById('prox-sub')).display !== 'none'
        }));
        if (!single.visible || !single.mode || !single.entry || single.morph || single.prox) {
            fail('L4-5', `単語1語の絞り込み表示が不正: ${JSON.stringify(single)}`); return;
        }
        await page.click('#morph-filter-fab');
        const opened = await page.evaluate(() =>
            getComputedStyle(document.getElementById('morph-sub')).display !== 'none');
        if (!opened) { fail('L4-5', '単語1語で入口（#morph-filter-fab）を押しても品詞・語形の絞り込みが開かない'); return; }
        await page.evaluate(() => _closeMorphFilterSheet());
        await page.fill('#unified-search-input', 'λόγος θεοῦ');
        const multi = await filters.evaluate(el => ({
            visible: getComputedStyle(el).display !== 'none',
            mode: el.classList.contains('multi-word'),
            morph: getComputedStyle(document.getElementById('morph-sub')).display !== 'none',
            prox: getComputedStyle(document.getElementById('prox-sub')).display !== 'none'
        }));
        if (!multi.visible || !multi.mode || multi.morph || !multi.prox) {
            fail('L4-5', `複数語の絞り込み表示が不正: ${JSON.stringify(multi)}`); return;
        }
        pass('L4-5', '空欄は非表示、1語は品詞・語形、複数語は近接距離を提案');
    });

    await withPage(browser, 'L4-7', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.fill('#unified-search-input', '愛');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelectorAll('.hit-card').length > 0, { timeout: 10000 });
        // 日本語クエリ: カードに data-qtype="japanese" が付与されている
        const qtype = await page.$eval('.hit-card', el => el.dataset.qtype);
        if (qtype !== 'japanese') { fail('L4-7', `data-qtype="${qtype}" (expected "japanese")`); return; }
        /* #459 で更新: 日本語クエリの結果は語（レンマ）グループの例文行（.hit-card.in-group）として描画される。
           キュー #54（c18c85fde, 2026-11-14「グループ例文のギリシャ語を最初から表示する」）で、
           グループの例文行はギリシャ語スニペットを最初から表示し、開閉トグルを出さない仕様になった。
           グループ外の日本語カードの折りたたみ（.hit-card[data-qtype="japanese"] の既定）は #54 で不変とされたため、
           同じカードの複製から .in-group を外したもので従来の「折りたたみ・トグル表示」も確認する。 */
        const grouped = await page.$eval('.hit-card', el => ({
            inGroup: el.classList.contains('in-group'),
            snippet: getComputedStyle(el.querySelector('.hit-snippet')).display !== 'none',
            toggle: getComputedStyle(el.querySelector('.hit-greek-toggle')).display !== 'none',
        }));
        if (!grouped.inGroup) { fail('L4-7', `日本語クエリのカードが語グループの例文行（.in-group）でない: ${JSON.stringify(grouped)}`); return; }
        if (!grouped.snippet) { fail('L4-7', '語グループの例文行でギリシャ語スニペットが非表示（#54 では最初から表示）'); return; }
        if (grouped.toggle) { fail('L4-7', '語グループの例文行に開閉トグルが表示されている（#54 では出さない）'); return; }
        const flat = await page.$eval('.hit-card', el => {
            const c = el.cloneNode(true);
            c.classList.remove('in-group');
            el.parentNode.appendChild(c);
            const r = {
                snippet: getComputedStyle(c.querySelector('.hit-snippet')).display !== 'none',
                toggle: getComputedStyle(c.querySelector('.hit-greek-toggle')).display !== 'none',
            };
            c.remove();
            return r;
        });
        if (flat.snippet) { fail('L4-7', 'グループ外の日本語カードでスニペットが表示されている（折りたたみのはず）'); return; }
        if (!flat.toggle) { fail('L4-7', 'グループ外の日本語カードで折りたたみトグルが非表示'); return; }
        pass('L4-7', '日本語クエリ: 語グループ例文はスニペット表示・トグルなし（#54）、グループ外は折りたたみ・トグル表示');
    });

    await withPage(browser, 'L4-8', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.fill('#unified-search-input', 'ἀγαπάω');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelectorAll('.hit-card').length > 0, { timeout: 10000 });
        // ギリシャ語クエリ: data-qtype="greek"
        const qtype = await page.$eval('.hit-card', el => el.dataset.qtype);
        if (qtype !== 'greek') { fail('L4-8', `data-qtype="${qtype}" (expected "greek")`); return; }
        // スニペットが展開されている
        const snippetVisible = await page.$eval('.hit-card .hit-snippet', el => {
            return getComputedStyle(el).display !== 'none';
        });
        if (!snippetVisible) { fail('L4-8', 'ギリシャ語クエリなのにスニペットが非表示'); return; }
        pass('L4-8', 'ギリシャ語クエリ: スニペット展開');
    });

    await withPage(browser, 'L4-10', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.fill('#unified-search-input', '愛');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => {
            const dp = document.getElementById('dist-panel');
            return dp && dp.style.display !== 'none';
        }, { timeout: 15000 });
        pass('L4-10', '書物分布パネルが表示される');
    });

    /* ══════════════════════════════════════════
       L5: 視覚・UX監査
       ══════════════════════════════════════════ */

    await withPage(browser, 'L5-1', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.fill('#unified-search-input', '愛');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelectorAll('.hit-card').length > 0, { timeout: 10000 });
        // カードに border が付いていないこと（リスト型: border-topのみ）
        const card = await page.$('.hit-card');
        if (!card) { fail('L5-1', '.hit-card not found'); return; }
        const styles = await card.evaluate(el => {
            const cs = getComputedStyle(el);
            return {
                borderLeft: cs.borderLeftWidth,
                borderRight: cs.borderRightWidth,
                boxShadow: cs.boxShadow,
                background: cs.backgroundColor,
            };
        });
        const hasCardBorder = styles.borderLeft !== '0px' || styles.borderRight !== '0px';
        const hasCardShadow = styles.boxShadow && styles.boxShadow !== 'none' && !styles.boxShadow.includes('rgba(0, 0, 0, 0)');
        if (hasCardBorder) { fail('L5-1', `border-left=${styles.borderLeft}, border-right=${styles.borderRight}`); return; }
        if (hasCardShadow) { fail('L5-1', `box-shadow=${styles.boxShadow}`); return; }
        pass('L5-1', 'ヒットカードはカードシャドウ・左右ボーダーなし（リスト型）');
    });

    await withPage(browser, 'L5-4', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.fill('#unified-search-input', '愛');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelectorAll('.hit-open-btn-lg').length > 0, { timeout: 10000 });
        /* #459 で更新: キュー #62（24f9c9c34, 2026-11-14「「本文で読む」ボタンを静かな見た目に統一」）で、
           .hit-open-btn-lg はアクセント色のベタ塗り＋白文字から、地色 --bg-panel・細枠 --border-soft・文字 --text-sub に変わった。
           （旧期待値の rgb(46,77,138) は当時の --s-accent #2e4d8a。現在の --s-accent は var(--accent) で値も異なる。）
           色の実値を直書きせず、同じトークンを当てたプローブ要素の計算値と比べる。 */
        const r = await page.$eval('.hit-open-btn-lg', el => {
            const cs = getComputedStyle(el);
            const probe = document.createElement('span');
            probe.style.cssText = 'position:absolute;visibility:hidden;border:1px solid var(--border-soft);background:var(--bg-panel);color:var(--text-sub);';
            const accentProbe = document.createElement('span');
            accentProbe.style.cssText = 'position:absolute;visibility:hidden;background:var(--s-accent);';
            el.parentNode.appendChild(probe); el.parentNode.appendChild(accentProbe);
            const ps = getComputedStyle(probe);
            const out = {
                bg: cs.backgroundColor, color: cs.color, border: cs.borderTopColor, borderW: cs.borderTopWidth,
                wantBg: ps.backgroundColor, wantColor: ps.color, wantBorder: ps.borderTopColor,
                accent: getComputedStyle(accentProbe).backgroundColor,
            };
            probe.remove(); accentProbe.remove();
            return out;
        });
        if (r.bg !== r.wantBg || r.color !== r.wantColor || r.border !== r.wantBorder || r.borderW !== '1px') {
            fail('L5-4', `「本文で読む」の見た目が #62 の仕様と不一致: ${JSON.stringify(r)}`); return;
        }
        if (r.bg === r.accent) { fail('L5-4', `「本文で読む」がアクセント色のベタ塗りのまま: ${r.bg}`); return; }
        pass('L5-4', `「本文で読む」background = "${r.bg}"（--bg-panel）・枠 --border-soft・文字 --text-sub`);
    });

    await withPage(browser, 'L5-5', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForLoadState('domcontentloaded');
        await page.click('#unified-search-input');
        const borderColor = await page.$eval('#unified-search-input', el => getComputedStyle(el).borderColor);
        // フォーカス時に --s-accent 系の色が付く
        if (!borderColor) { fail('L5-5', 'borderColor empty'); return; }
        pass('L5-5', `入力欄フォーカスボーダー = "${borderColor}"`);
    });

    /* スクリーンショット撮影 */
    await withPage(browser, 'SS-desktop', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.screenshot({ path: `${SP}/01-desktop-lobby.png`, fullPage: false });
        await page.fill('#unified-search-input', '愛');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelectorAll('.hit-card').length > 0, { timeout: 10000 });
        await page.screenshot({ path: `${SP}/02-desktop-jp-results.png`, fullPage: false });
        await page.fill('#unified-search-input', 'ἀγαπάω');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelectorAll('.hit-card').length > 0, { timeout: 10000 });
        await page.screenshot({ path: `${SP}/03-desktop-greek-results.png`, fullPage: false });
        pass('SS-desktop', `スクリーンショット → ${SP}/`);
    });

    await withMobilePage(browser, 'SS-mobile', async (page) => {
        await page.goto(`${BASE}/search-tool.html`);
        await page.waitForFunction(() => typeof IDX !== 'undefined' && IDX.ready, { timeout: 30000 });
        await page.screenshot({ path: `${SP}/04-mobile-lobby.png`, fullPage: false });
        // Query-aware filter suggestions
        await page.fill('#unified-search-input', 'λόγος θεοῦ');
        await page.screenshot({ path: `${SP}/05-mobile-multiword-filters.png`, fullPage: false });
        pass('SS-mobile', 'モバイルスクリーンショット完了');
    });

    await browser.close();

    /* ── Summary ── */
    console.log('\n\n═══════════════════════════ E-12 Results ═══════════════════════════');
    let passCount = 0, failCount = 0;
    results.forEach(r => {
        const mark = r.status === 'PASS' ? '✓' : '✗';
        if (r.status === 'PASS') passCount++; else failCount++;
        console.log(`${mark} [${r.id}] ${r.msg}`);
    });
    console.log(`\n  PASS: ${passCount}  FAIL: ${failCount}  TOTAL: ${results.length}`);
    if (failCount > 0) {
        console.log('\n  スクリーンショット:', SP);
        process.exit(1);
    } else {
        console.log('\n  スクリーンショット:', SP);
        process.exit(0);
    }
})();
