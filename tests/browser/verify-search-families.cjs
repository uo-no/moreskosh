#!/usr/bin/env node
/**
 * verify-search-families.cjs — Greekn の語族チップ（キュー #845）のブラウザ検証
 *
 *   F1. 確定した17語族・54語のどれで引いても、その語族の語だけが並び、件数は索引の全ヒットと同じ
 *   F2. ἀγαπάω・ἀγάπη・ἀγαπητός、πίστις 系：タブの下に件数つきで並び、今の語が選択状態。押すとその語に切り替わり、件数は見出しの合計と同じ
 *   F3. 表に無い語（ἀγαθός・λόγος・ἐλπίς）・引用符つきの形・番号・関係タブではチップの段が出ない
 *   F4. 活用形（ἠγάπησεν）・アクセント無しでも同じ語族が出る。日本語「愛」の段（すべて＋件数）は変わらない
 *   F5. 語のページを開いたままチップを押すと、移った先の語のページになる（統語タブでは統語のまま）
 *   F6. 文法の絞り込み中は、チップの件数も押したときの件数と同じ
 *   F7. チップの見た目は日本語検索の段と同じ。横にはみ出さず、選択中のチップが見える。ページのエラーなし
 *
 * 実行：node tests/browser/verify-search-families.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve, openPage } = require('./lib/screen-env.cjs');
const { families } = require('../../public/assets/data/word-families.json');

let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };
const T = { timeout: 90000 };

/* 画面の中で検索し、段の中身と見出しの合計を返す */
const search = (page, q) => page.evaluate(async (q) => { document.getElementById('unified-search-input').value = q; await unifiedSearch(); }, q).then(() => read(page));
const read = (page) => page.evaluate(() => {
  const row = document.getElementById('lemma-tabs');
  const tabs = [...row.querySelectorAll('.lemma-tab')];
  const num = (e) => (e ? Number(e.textContent.replace(/\D/g, '')) : null);
  const a = row.querySelector('.lemma-tab.active');
  const total = document.querySelector('.result-count-total');
  const st = a && getComputedStyle(a), rr = row.getBoundingClientRect(), ar = a && a.getBoundingClientRect();
  const gt = document.getElementById('genre-tabs').getBoundingClientRect();
  return {
    shown: row.getClientRects().length > 0, words: tabs.map((b) => b.dataset.lemma || 'すべて'), counts: tabs.map((b) => num(b.querySelector('.lemma-tab-count'))),
    active: tabs.filter((b) => b.classList.contains('active')).map((b) => b.dataset.lemma || 'すべて'), activeCount: a && num(a.querySelector('.lemma-tab-count')),
    total: total ? Number((total.textContent.replace(/,/g, '').match(/\d+/) || [])[0]) : null,
    style: st && [st.borderRadius, st.padding, st.fontSize, st.backgroundColor, st.color, a.offsetHeight].join('|'),
    inView: !!ar && ar.left >= rr.left - 1 && ar.right <= rr.right + 1, below: rr.top >= gt.bottom - 1,
    over: document.documentElement.scrollWidth - document.documentElement.clientWidth, path: decodeURIComponent(location.pathname),
  };
});
const click = async (page, w) => { await page.locator(`#lemma-tabs .lemma-tab[data-lemma="${w}"]`).click(T); await page.waitForFunction((w) => !isSearching && _lastQuery === w, w, T); };

async function run(browser, base, vp) {
  const { ctx, page } = await openPage(browser, base, vp);
  const n = (s) => `${vp} ${s}`;
  try {
    await page.goto(base + '/ja/search/' + encodeURIComponent('ἀγαπάω'));
    await page.waitForFunction(() => IDX.l3Ready && !isSearching && document.querySelector('#lemma-tabs .lemma-tab') && !document.getElementById('result-count-provisional'), null, T);
    let s = await read(page);
    check(n('F2 URL で ἀγαπάω を開くと、タブの下に 353／131／78 が並び ἀγαπάω が選択'), s.shown && s.below && s.words.join() === 'ἀγαπάω,ἀγάπη,ἀγαπητός' && s.counts.join() === '353,131,78' && s.active.join() === 'ἀγαπάω', JSON.stringify(s));
    for (const w of ['ἀγάπη', 'ἀγαπητός', 'ἀγαπάω']) {
      const before = s.counts[s.words.indexOf(w)];
      await click(page, w); s = await read(page);
      check(n(`F2 ${w} を押すと切り替わり、押す前の件数＝見出しの合計`), s.active.join() === w && s.total === before && s.activeCount === before && s.path.endsWith('/search/' + w) && s.inView && s.over <= 0, `${before} ${JSON.stringify(s)}`);
    }
    const greekStyle = s.style;

    const bad = [];
    for (const f of families) for (const w of f.lemmas) {
      await search(page, w);
      /* 選択中のチップまでの横スクロールは滑らかに動くので、見える位置に来るまで待つ */
      await page.waitForFunction(() => { const r = document.getElementById('lemma-tabs').getBoundingClientRect(), a = document.querySelector('#lemma-tabs .lemma-tab.active'); if (!a) return false; const b = a.getBoundingClientRect(); return b.left >= r.left - 1 && b.right <= r.right + 1; }, null, { timeout: 3000 }).catch(() => {});
      const r = await read(page);
      if (!(r.shown && r.words.join() === f.lemmas.join() && r.active.join() === w && r.activeCount === r.total && r.inView && r.over <= 0)) bad.push(w + JSON.stringify(r));
      f.seen = f.seen || r.counts.join();
      if (f.seen !== r.counts.join()) bad.push(`${w} 件数が語ごとに違う`);
    }
    check(n('F1 54語すべてで、語族の語だけが並び、今の語が選択、件数が見出しと一致'), bad.length === 0, bad.slice(0, 3).join(' / '));

    for (const q of ['ἀγαθός', 'λόγος', 'ἐλπίς', '"ἀγάπη"', 'G26']) {
      s = await search(page, q);
      check(n(`F3 ${q} ではチップの段が出ない`), !s.shown && s.words.length === 0 && s.total > 0, JSON.stringify(s));
    }
    s = await search(page, 'ἠγάπησεν');
    check(n('F4 活用形 ἠγάπησεν でも愛の語族が出て ἀγαπάω が選択'), s.active.join() === 'ἀγαπάω' && s.words.length === 3 && s.activeCount === s.total, JSON.stringify(s));
    s = await search(page, 'πιστις');
    check(n('F4 アクセント無しの πιστις でも信の語族'), s.active.join() === 'πίστις' && s.words.length === 5, JSON.stringify(s));
    s = await search(page, '愛');
    check(n('F4 日本語「愛」の段は変わらない（すべて・ἀγαπάω 353・ἀγάπη 131・ἀγαπητός 61 …）'), s.words[0] === 'すべて' && s.active.join() === 'すべて' && ['353', '131', '61'].every((c, i) => String(s.counts[s.words.indexOf(['ἀγαπάω', 'ἀγάπη', 'ἀγαπητός'][i])]) === c), JSON.stringify(s));
    check(n('F7 選択中のチップの形・色・高さが日本語検索の段と同じ'), s.style === greekStyle, `${s.style} / ${greekStyle}`);

    /* 関係・統語タブ */
    await search(page, 'ἀγάπη');
    await page.evaluate(() => _onGenreTabClick('rel')); await page.waitForFunction(() => !isSearching, null, T);
    s = await read(page); check(n('F3 関係タブでは出ない'), !s.shown, JSON.stringify(s));
    await page.evaluate(() => _onGenreTabClick('syn')); await page.waitForFunction(() => !isSearching, null, T);
    await click(page, 'ἀγαπητός'); s = await read(page);
    check(n('F5 統語タブではチップを押しても統語のまま切り替わる'), s.active.join() === 'ἀγαπητός' && await page.evaluate(() => _genreTab === 'syn' && _synTabTargets().join() === 'ἀγαπητός'));
    await page.evaluate(() => _onGenreTabClick('morph')); await page.waitForFunction(() => !isSearching, null, T);

    /* 語のページ */
    await page.waitForSelector('#result-query-label.has-word-page', T);
    await page.locator('#result-query-label').click(T);
    await page.waitForSelector('#igsd-page .igsd-head', T);
    await click(page, 'ἀγάπη');
    const wp = await page.waitForFunction(() => { const h = document.querySelector('#igsd-page .igsd-head'); return h && h.textContent.includes('ἀγάπη'); }, null, { timeout: 20000 }).then(() => true, () => false);
    s = await read(page); check(n('F5 語のページからチップで移ると、移った先の語のページになる'), wp && s.shown && s.active.join() === 'ἀγάπη', JSON.stringify(s));
    await page.locator('#igsd-page .igsd-back').click(T);
    s = await read(page); check(n('F5 「検索結果に戻る」で ἀγάπη の結果に戻り、チップは残る'), s.shown && s.total === 131 && s.active.join() === 'ἀγάπη', JSON.stringify(s));

    /* 文法の絞り込み（属格） */
    await page.evaluate(() => { _morphSel.case.add('G'); _layers.morph = true; });
    s = await search(page, 'ἀγάπη');
    const want = s.counts[s.words.indexOf('ἀγαπητός')];
    await click(page, 'ἀγαπητός'); s = await read(page);
    check(n('F6 属格で絞り込み中も、チップの件数＝押したときの件数'), want > 0 && want < 78 && s.total === want, `${want} ${JSON.stringify(s)}`);
    check(n('ページのエラーなし'), page.errors.length === 0, page.errors.join(' | '));
    if (process.env.SHOT) { await page.evaluate(() => _morphSel.case.clear()); for (const [k, q] of [['love', 'ἀγάπη'], ['righteousness', 'δικαιόω']]) { await search(page, q); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOT}/${k}-${vp}.png` }); } }
  } finally { await ctx.close(); }
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try { await Promise.all([run(browser, base, 'sp'), run(browser, base, 'pc')]); } finally { await browser.close(); srv.close(); }
  console.log(fail ? `\nFAIL ${fail} 件` : '\nすべて PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
