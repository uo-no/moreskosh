#!/usr/bin/env node
/**
 * verify-prep-columns.cjs — FishGate の PC の列（列ごとに中身を選ぶ。キュー #944）のブラウザ検証
 *
 *   T1. 既定＝本文＋［比較｜関連｜辞書］の2列。ヘッダー：箇所名は1つ目、命題の欄は2つ目の列の左端。右端はメモと書き出す。人のアイコンは無い
 *   T2. ＋ で列を足す・× で閉じる。＋は4列まで。同じ中身も足せる（#955。タブ・移動・複数の列の詳しい検査は verify-prep-tabs.cjs）
 *   T3. 本文を閉じて 比較＋辞書 の2列にできる。語・節の選択は残った列で連動し、メモの入口は1つ残る。最後の1列は閉じられない
 *   T4. 列の並びと幅は再読み込みの後も同じ。以前の構成（layout・sizes・textLayout）は読み替える
 *   T5. 用例の列：入口から開く・4列のときも入れ替えずに足す（#955）・＋から開くと使い方か選んだ語の用例
 *   T6. 命題の欄：そのまま書ける・未保存が見える・Esc で外れる・保存できる
 *   T7. 「設定」にアカウントの入口。箇所シートの旧約・新約（PC・スマホ）。比較のシート
 *   T8. 旧約：辞書・用例の列は出ない（並びは残る）。スマホ幅には列の部品が出ない
 *
 * 実行：node tests/browser/verify-prep-columns.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + JSON.stringify(detail) : ''}`); };
const NT = '/prep/MAT/3/1-17';

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const errors = [];
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body, .cmp-pane .cmp-lookup') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(300);
  };
  async function open(w, url, { conf, mobile } = {}) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: 800 } }, mobile ? { isMobile: true, hasTouch: true } : {}));
    ctx.setDefaultTimeout(8000);
    await ctx.addInitScript((c) => { if (c && !sessionStorage.getItem('__s')) { sessionStorage.setItem('__s', '1'); localStorage.setItem('compare_config_v1', c); } }, conf ? JSON.stringify(conf) : null);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const st = (page) => page.evaluate(() => {
    const x = (s) => { const e = document.querySelector(s); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().left) : null; };
    const panes = [...document.querySelectorAll('.cmp-main > .cmp-pane')].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return {
      cols: panes.map((p) => p.dataset.col), units: panes.map((p) => p.dataset.unit), lefts: panes.map((p) => Math.round(p.getBoundingClientRect().left)), ws: panes.map((p) => Math.round(p.getBoundingClientRect().width)),
      heads: panes.map((p) => [...p.querySelectorAll('.cmp-itabs .cmp-itab')].map((b) => b.textContent.trim()).join('|')),
      x: [...document.querySelectorAll('[data-act="col-x"]')].filter((b) => b.offsetParent).length, plus: document.querySelectorAll('[data-act="col-add"]').length,
      memo: [...document.querySelectorAll('[data-pnrec="memo"]')].filter((b) => b.offsetParent).length, memoIn: !!document.querySelector('.cmp-bar-tools [data-pnrec="memo"]'),
      place: x('.cmp-barplace'), prop: x('.cmp-bar .cmp-prop-in'), exp: x('.cmp-export-b'), over: document.documentElement.scrollWidth - innerWidth,
    };
  });
  const add = async (page, from, id) => { await page.click(`[data-act="col-add"][data-col="${from}"]`); await page.click(`[data-act="col-pick"][data-v="${id}"]`); await settle(page); };
  const close = async (page, id) => { await page.click(`.cmp-pane[data-col="${id}"] ${id === 'insp' || id === 'read' ? '[data-act="col-x"]' : '[data-act="tab-x"]'}`); await settle(page); };   /* #955：タブが1つの列は、タブの×で閉じる */
  const word = async (page, sel) => { await page.click(sel); await settle(page); await page.waitForTimeout(300); };
  const GK = '.cmp-pane[data-col="read"] :is(.wlv-chip, .cmp-seg)[data-vid], .cmp-pane[data-col="read"] .cmp-verse :is(.wlv-chip, .cmp-seg)';

  async function wide() {
    const { ctx, page } = await open(1440, NT);
    let s = await st(page);
    check('T1：既定は本文＋［比較｜関連｜辞書］', s.cols.join() === 'read,insp' && s.heads[1] === '比較|関連|辞書' && Math.abs(s.ws[0] - s.ws[1]) <= 2, s);
    check('T1：箇所名は1つ目、命題の欄は2つ目の列の左端', s.place - s.lefts[0] >= 0 && s.place - s.lefts[0] <= 24 && Math.abs(s.prop - s.lefts[1]) <= 12, s);
    check('T1：右端はメモと書き出す。人のアイコンは無い', s.memo === 1 && s.memoIn && s.exp > s.prop && !(await page.$('.cmp-bar .cmp-avatar, .cmp-bar [data-act="settings"]')), s);
    check('T1：各列に＋。列を閉じるボタンは本文の列とタブが2つ以上の列（#966）。別の入口は無い', s.x === 2 && s.plus === 2 && !(await page.$('.cmp-panel-b, [data-act="add-pane"], [data-four], [name="cmp-tl"]')), s);

    await page.evaluate(() => { const b = document.querySelector('.cmp-pane[data-col="read"] .cmp-body'); b.scrollTop = 200; b.dataset.keep = '1'; });
    await add(page, 'insp', 'dict');
    s = await st(page);
    check('T2：＋で辞書を選ぶと押した列の右に増え、開いているタブはそのまま', s.cols.join() === 'read,insp,dict' && s.heads[1] === '比較|関連|辞書' && s.heads[2] === '辞書', s);
    check('T2：中央の本文は描き直さず位置も保つ', await page.evaluate(() => { const b = document.querySelector('.cmp-pane[data-col="read"] .cmp-body'); return b.dataset.keep === '1' && Math.abs(b.scrollTop - 200) < 80; }));
    await add(page, 'dict', 'xref');
    s = await st(page);
    check('T2：4つまで足せる', s.cols.join() === 'read,insp,dict,xref' && s.heads[1] === '比較|関連|辞書', s);
    await page.click('[data-act="col-add"][data-col="xref"]');
    check('T2：4列のときは、＋の一覧から足せない', await page.evaluate(() => { const b = [...document.querySelectorAll('.cmp-colm button')]; return b.length === 5 && b.every((x) => x.disabled); }));
    await page.keyboard.press('Escape');
    check('T2：一覧は Esc で閉じ、＋に戻る', await page.evaluate(() => !document.querySelector('.cmp-colm') && document.activeElement.dataset.act === 'col-add'));
    await close(page, 'dict');
    s = await st(page);
    check('T2：×で閉じても、ほかの列とタブは変わらない', s.cols.join() === 'read,insp,xref' && s.heads[1] === '比較|関連|辞書', s);
    await page.click('.cmp-toast button:has-text("取り消す")'); await settle(page);
    check('T2：取り消すと元の並び', (await st(page)).cols.join() === 'read,insp,dict,xref');

    await close(page, 'xref'); await close(page, 'read'); await close(page, 'insp');
    s = await st(page);
    check('T3：最後の1列は閉じられず、メモの入口は1つ残る', s.cols.join() === 'dict' && s.x === 0 && s.plus === 1 && s.memo === 1 && s.memoIn && s.prop > s.place, s);
    await page.evaluate(() => window.__compare.setLayout(['cmp', 'dict'])); await settle(page);
    s = await st(page);
    check('T3：比較＋辞書の2列（本文なし）', s.cols.join() === 'cmp,dict' && s.units.join() === 'text,dict' && s.heads.join() === '比較,辞書' && s.over <= 0, s);
    await word(page, '.cmp-pane[data-col="cmp"] .cmp-verse[data-v="2"] :is(.wlv-chip, .cmp-seg)');
    check('T3：比較で語を押すと、辞書がその語を開く', await page.evaluate(() => !!document.querySelector('.cmp-pane[data-col="dict"] .cmp-card.is-open') && window.__compare.state.selVerse === 2));
    check('T3：列が1つの本文でも開ける', await (async () => { await page.evaluate(() => window.__compare.setLayout(['read'])); await settle(page); const t = await st(page); return t.cols.join() === 'read' && t.memo === 1; })());

    /* 幅 */
    await page.evaluate(() => window.__compare.setLayout(['cmp', 'read'])); await settle(page);
    const g = await page.locator('.cmp-gutter').boundingBox();
    await page.mouse.move(g.x + 3, 400); await page.mouse.down(); await page.mouse.move(g.x - 147, 400, { steps: 4 }); await page.mouse.up();
    const w1 = await st(page);
    check('T4：区切りのドラッグで両隣の幅が変わる', Math.abs(w1.lefts[1] - (g.x + 6 - 150)) <= 4, { w1, g });
    check('T4：命題の欄も列に付いて動く', Math.abs(w1.prop - w1.lefts[1]) <= 12, w1);
    await page.reload(); await settle(page);
    const w2 = await st(page);
    check('T4：再読み込みの後も同じ並びと幅', w2.cols.join() === 'cmp,read' && Math.abs(w2.lefts[1] - w1.lefts[1]) <= 2, { w1, w2 });
    await ctx.close();
  }
  async function migrate() {
    const old = { layout: '2h', panes: ['read', 'insp'], uiv: 901, rv: 666, insp: { tab: 'xref' }, mats: ['tr:JA1955'], textLayout: 'columns', sizes: { '2h': { cols: [0.7, 0.3] } } };
    const { ctx, page } = await open(1440, NT, { conf: old });
    let s = await st(page);
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')));
    check('T4：以前の構成は、同じ並び・タブ・幅の比で開く', s.cols.join() === 'read,insp' && s.units[1] === 'xref' && Math.abs(s.ws[0] / (s.ws[0] + s.ws[1]) - 0.7) < 0.02 && !('textLayout' in c) && !('sizes' in c) && c.layout === '2h', { s, c });
    await page.click('[data-itab="cmp"]'); await settle(page);
    check('T4：横に並べる設定は、縦に重ねる表示になる', await page.evaluate(() => !document.querySelector('.cmp-cols') && document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse').length === 17));
    await ctx.close();
    const b = await open(1440, NT, { conf: Object.assign({}, old, { layout: '1', panes: ['read'], sizes: {} }) });
    check('T4：右の面を閉じていた構成は、本文だけで開く', (await st(b.page)).cols.join() === 'read');
    await b.ctx.close();
    const x = await open(1440, NT, { conf: Object.assign({}, old, { cols: ['zzz', 'dict', 'dict', 3], colw: { dict: 'a' } }) });
    check('T4：壊れた並びは読める分だけ使う', (await st(x.page)).cols.join() === 'dict');
    await x.ctx.close();
  }
  async function look() {
    const { ctx, page } = await open(1440, NT);
    await add(page, 'insp', 'look');
    let s = await st(page);
    check('T5：語を選ばずに用例の列を開くと、使い方だけ', s.cols.join() === 'read,insp,look' && /用例を調べる/.test(await page.innerText('.cmp-pane[data-col="look"] .cmp-body')), s);
    await word(page, GK);
    await page.click('.cmp-pane[data-insp] [data-entry="word"]'); await settle(page);
    s = await st(page);
    check('T5：「もう少し見る」は用例の列に出る', s.cols.join() === 'read,insp,look' && s.units[2] === 'word' && s.heads[2] === '語の詳細', s);
    await page.click('.cmp-pane[data-insp] [data-entry="use"]'); await settle(page);
    s = await st(page);
    check('T5：「用例を調べる」は同じ列の中身を替える', s.units[2] === 'lookup' && s.heads[2] === '用例' && (await page.locator('.cmp-lookup').isVisible()), s);
    await close(page, 'look');
    check('T5：×で閉じる', (await st(page)).cols.join() === 'read,insp' && !(await page.locator('.cmp-lookup').isVisible()));
    await add(page, 'insp', 'look');
    await page.waitForFunction(() => { const e = document.querySelector('.cmp-pane[data-col="look"] .cmp-lookup'); return e && e.offsetParent; }).catch(() => {});
    check('T5：語を選んでいれば、＋からその語の用例が出る', (await st(page)).units[2] === 'lookup' && (await page.locator('.cmp-lookup').isVisible()));
    await page.evaluate(() => window.__compare.setLayout(['read', 'dict', 'cmp', 'xref'])); await settle(page);
    await word(page, '.cmp-pane[data-col="read"] .cmp-verse[data-v="2"] :is(.wlv-chip, .cmp-seg)');
    await page.click('.cmp-pane[data-col="dict"] [data-entry="word"]'); await settle(page);
    s = await st(page);
    check('T5：4列のときも、開いている列を閉じずに足す（#955）', s.cols.length === 5 && ['read', 'dict', 'cmp', 'xref', 'look'].every((c) => s.cols.includes(c)) && s.units[s.cols.indexOf('look')] === 'word' && s.over <= 0, s);
    await close(page, 'look');
    s = await st(page);
    check('T5：×で閉じると元の4列', s.cols.join() === 'read,dict,cmp,xref', s);
    await ctx.close();
  }
  async function head() {
    const { ctx, page } = await open(1280, NT);
    await page.click('.cmp-bar .cmp-prop-in'); await page.keyboard.type('悔い改めを告げる声');
    check('T6：書いているあいだは「保存する」が見える', await page.locator('.cmp-bar [data-prop="save"]').isVisible());
    await page.keyboard.press('Escape');
    check('T6：Esc で外れ、未保存と「保存する」が見えたまま', await page.evaluate(() => !document.activeElement.matches('textarea')) && await page.locator('.cmp-bar .cmp-propb-d').isVisible() && await page.locator('.cmp-bar [data-prop="save"]').isVisible());
    await page.click('.cmp-bar .cmp-prop-in'); await page.click('.cmp-bar [data-prop="save"]');
    check('T6：押した瞬間に欄が閉じず、「保存する」が効く', await page.waitForFunction(() => /保存しました|保存できません/.test(document.querySelector('.cmp-bar .cmp-prop-msg').textContent)).then(() => true, () => false));

    await page.click('.cmp-side [data-act="view"]');
    const v = await page.evaluate(() => { const p = document.querySelector('#cmp-view'); return { t: p.innerText, l: [...p.querySelectorAll('a')].map((a) => a.getAttribute('href').split('?')[0]), all: document.querySelectorAll('[data-acct-link]').length, top: p.contains(document.elementFromPoint(p.getBoundingClientRect().right - 20, p.getBoundingClientRect().bottom - 20)) }; });
    check('T7：「設定」に文字の大きさとアカウント（入口は1つ）', /文字の大きさ/.test(v.t) && /アカウント設定/.test(v.t) && /@/.test(v.t) && v.l.join() === '/account,/terms,/privacy' && v.all === 1 && v.top, v);
    await page.keyboard.press('Escape');
    await page.click('[data-itab="cmp"]');
    const m = await page.evaluate(() => { const p = document.querySelector('.cmp-tmenu:not([hidden])'), r = (q) => p.querySelector(q).getBoundingClientRect(); return { all: r('[data-act="mats-all-tr"]').bottom <= r('.cmp-mat-row').top + 1, imp: r('[data-act="mats-import"]').left > r('.cmp-mats-h b').right, t: p.innerText }; });
    check('T7：比較のシートは、見出しの右に持ち込み、すべて選ぶは一覧の上、並べ方と説明は無い', m.all && m.imp && !/並べ方|目安|ありません/.test(m.t), m);
    await page.click('[data-act="mats-all-tr"]');
    check('T7：「訳文をすべて選ぶ」が効く', await page.evaluate(() => [...document.querySelectorAll('.cmp-tmenu:not([hidden]) input[value^="tr:"]')].every((i) => i.checked)));
    await page.keyboard.press('Escape');
    await ctx.close();
  }
  async function place(mobile) {
    const n = mobile ? 'スマホ' : 'PC', { ctx, page } = await open(mobile ? 390 : 1440, NT, { mobile });
    await page.locator('[data-act="place"]:visible').first().click(); await page.waitForTimeout(300);
    const on = () => page.evaluate(() => ({ part: document.querySelector('.cmp-pk-part.on').dataset.v, above: document.querySelector('#cmp-pk-parts').getBoundingClientRect().bottom <= document.querySelector('#cmp-pk-steps').getBoundingClientRect().top + 1, books: [...document.querySelectorAll('#cmp-pk-book button')].map((b) => b.dataset.v) }));
    let o = await on();
    check(`T7（${n}）：今の箇所の側（新約）で開く`, o.part === 'nt' && o.above && o.books.length === 27, o);
    await page.click('[data-act="pk-part"][data-v="ot"]');
    o = await on();
    check(`T7（${n}）：旧約に切り替えると旧約の書だけ`, o.part === 'ot' && o.books.length === 39 && await page.locator('#cmp-pk-book').isVisible(), o);
    await page.click('#cmp-pk-book button >> nth=0'); await page.waitForTimeout(300);
    await page.click('#cmp-pk-ch button >> nth=1'); await page.waitForTimeout(500);
    await page.locator('.cmp-pk-foot [data-act="pk-go"], .cmp-pk-go').first().click(); await settle(page);
    check(`T7（${n}）：旧約の章まで開ける`, /GEN\/2/.test(page.url()), page.url());
    await page.locator('[data-act="place"]:visible').first().click(); await page.waitForTimeout(300);
    check(`T7（${n}）：旧約の箇所では旧約の側で開く`, (await on()).part === 'ot');
    if (mobile) check('T8：スマホ幅に列・命題の欄の部品が出ない', await page.evaluate(() => !document.querySelector('[data-act^="col-"], [data-act="tab-x"], .cmp-ctab, .cmp-gutter, .cmp-bar-prop, .cmp-side')));
    await ctx.close();
  }
  async function ot() {
    const { ctx, page } = await open(1440, NT);
    await page.evaluate(() => window.__compare.setLayout(['read', 'cmp', 'dict'])); await settle(page);
    await page.goto(base + '/prep/GEN/1'); await settle(page);
    const s = await st(page);
    check('T8：旧約でも辞書の列を出す（#956）。並びは残す', s.cols.join() === 'read,cmp,dict' && s.units[1] === 'otcmp' && s.units[2] === 'dict' && (await page.evaluate(() => window.__compare.config.cols.join())) === 'read,cmp,dict', s);
    await page.goto(base + NT); await settle(page);
    check('T8：新約へ戻ると辞書の列も戻る', (await st(page)).cols.join() === 'read,cmp,dict');
    await ctx.close();
    for (const w of [800, 1024]) {
      const n = await open(w, NT);
      await n.page.evaluate(() => window.__compare.setLayout(['read', 'cmp', 'xref', 'dict'])); await settle(n.page);
      const t = await st(n.page);
      check(`T8：幅${w}で4列でも、列は280px以上で画面は横にはみ出さない`, t.over <= 0 && t.ws.every((x) => x >= 280), t);
      await n.ctx.close();
    }
  }
  const part = (n, f) => f().catch((e) => check(`${n}：最後まで動く`, false, e.message.split('\n').slice(0, 3).join(' ')));
  await Promise.all([part('T1〜T4', wide), part('T4', migrate), part('T5', look), part('T6・T7', head)]);
  await Promise.all([part('T7', () => place(false)), part('T7', () => place(true)), part('T8', ot)]);
  check('画面のエラーなし', !errors.length, errors);
  await browser.close();
  srv.close();
  console.log(`\n${results.filter(Boolean).length}/${results.length}`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
