/**
 * prep-mobile-nav.cjs — FishGate（/prep）の面の切り替えをテストから行う共通の手順（キュー #775）
 *
 * スマホ幅では、比較・関連・辞書は「読む」の切り替えの帯から開くパネル（#903：「調べる」は辞書タブの中）、記録の面は「書き出す」のシートの「記録を開く」。
 * PC 幅では、右の面のタブ［比較｜関連｜辞書］（#901。本文はいつも中央。「調べる」の結果は4つ目の面、#930）。幅を見て、利用者と同じ操作（押す）で切り替える。
 */
'use strict';
const mob = (page) => page.evaluate(() => matchMedia('(max-width: 760px)').matches);
/* 帯のタブを開く（開いていれば何もしない） */
async function openTab(page, id) {
  const b = page.locator(`#cmp-pn [data-pn="${id}"]`);
  await b.waitFor({ state: 'visible', timeout: 15000 });
  if (await b.evaluate((x) => !x.classList.contains('on'))) await b.click();
  await page.waitForSelector('#cmp-pn.is-open');
  await page.waitForTimeout(300);
}
/* パネルを閉じる（閉じていれば何もしない） */
async function closeTab(page) {
  const b = page.locator('#cmp-pn.is-open .cmp-pn-b.on');
  if (await b.count()) { await b.click(); await page.waitForTimeout(200); }
}
/* PC：右の面のタブを替える（右の面を閉じていれば開いてから） */
async function pcTab(page, id) {
  if (!(await page.locator('.cmp-pane[data-insp]').count())) await page.click('[data-act="add-pane"]');
  await page.locator(`.cmp-itab[data-itab="${id}"]`).click();
}
/* 調べる（辞書タブ）を開く・離れる。結果・組み立ての途中ならそのまま、そうでなければ語の並び */
async function openLookup(page) { if (await mob(page)) await openTab(page, 'dict'); else { await pcTab(page, 'dict'); await page.waitForTimeout(300); } }
async function closeLookup(page) { if (await mob(page)) await closeTab(page); else { if (await page.locator(PC_X).count()) await page.click(PC_X); await pcTab(page, 'cmp'); } }

/* ── #903・#918：「調べる」の操作。入口は、開いた語の「用例を調べる」だけ。
   条件の組み立て・保存した探し方・最近は、結果の画面の中（スマホ幅は「条件」を開いた中）。利用者と同じように、開いてから押す ── */
const PC_X = '.cmp-pane[data-unit="lookup"] [data-word="close"]';   /* #930：PC の用例は4つ目の面。辞書へ戻る操作は「×」 */
const LK = '#cmp-lookup ', DT = '#cmp-lookup .cmp-dt ', CARD = '.cmp-card.is-open ';
/* 結果の画面の条件（1行の要約）を開く */
async function openCond(page) {
  if (await page.$eval(LK + '.cmp-lk-cond', (d) => !d.open && d.offsetParent !== null).catch(() => false)) { await page.click(LK + '.cmp-lk-cond > summary'); await page.waitForTimeout(100); }
}
/* 結果の画面にする。辞書の語の並びにいるなら、lemma の語（指定が無ければ、開いている語か先頭の語）を開いて入る。組み立ての途中なら結果へ戻る */
async function enterLookup(page, lemma) {
  if (!(await page.locator('#cmp-lookup').isVisible())) {
    await page.waitForSelector('.cmp-cards .cmp-card');
    if (lemma) {
      const vid = await page.evaluate((l) => { const S = window.__compare.state, is = (t) => t && t.lemma.normalize('NFC') === l; if (is(S.byVid.get(S.selVid))) return S.selVid; const t = S.range.find(is); if (t) window.__compare.selectToken(t.verseId); return t && t.verseId; }, lemma.normalize('NFC'));
      if (!vid) throw new Error('この箇所に無い語：' + lemma);
      await page.waitForSelector(`.cmp-card.is-open[data-vid="${vid}"]`);
    } else if (!(await page.locator(CARD).count())) await page.locator('.cmp-card .cmp-card-h').first().click();
    await runSel(page);
  }
  if (await page.locator(LK + '[data-lk="build-off"]').isVisible()) await page.click(LK + '[data-lk="build-off"]');
  await page.waitForSelector(DT, { state: 'attached' });
  await page.waitForFunction(() => !/調べています/.test((document.querySelector('#cmp-lookup .cmp-lk-count') || {}).textContent || ''), null, { timeout: 90000 });
}
/* 結果の画面の「保存した探し方」（pins）・「最近」（hist）を開く。見出しが無ければ false */
async function openFold(page, id) {
  await enterLookup(page);
  await openCond(page);
  const b = page.locator(`${DT}[data-lk="fold"][data-c="${id}"]`);
  if (!(await b.count())) return false;
  if ((await b.getAttribute('aria-expanded')) !== 'true') { await b.click(); await page.waitForTimeout(100); }
  return true;
}
/* sel：[data-lk] のボタン（.cmp-lk-item:has-text("…") を前に付けて項目を指してもよい） */
async function lkClick(page, sel) {
  if (sel === '[data-lk="home"]' && !(await mob(page))) { if (!(await page.locator(PC_X).count())) await enterLookup(page); return page.click(PC_X); }
  const all = page.locator(LK + sel);
  if (!(await page.locator('#cmp-lookup').isVisible()) || !(await all.count())) await enterLookup(page);
  if (!(await all.count())) {   /* 畳んだ一覧の中 */
    const cut = sel.lastIndexOf(' [data-lk='), item = cut > 0 ? sel.slice(0, cut) + ' ' : '';
    for (const id of ['pins', 'hist']) {
      if (!(await openFold(page, id))) continue;
      if (await all.count()) break;
      const more = page.locator(DT + item + '[data-lk="more-item"][aria-expanded="false"]');
      if (await more.count()) { await more.first().click(); await page.waitForTimeout(100); }
      if (await all.count()) break;
    }
  }
  if (await page.locator(LK + '.cmp-lk-cond ' + sel).count()) await openCond(page);
  return page.click(LK + sel);
}
/* 選んでいる語の既定の条件で調べる（開いた語の「用例を調べる」） */
async function runSel(page) {
  const b = CARD + '[data-lk="run-token"]';
  await page.waitForSelector(b + ':not([disabled])', { timeout: 40000 });
  await page.waitForTimeout(500);   /* 語義などが入って描き直されるのを待つ */
  await page.click(b);
}
/* 記録の面（スマホ幅）：書き出す → 記録を開く */
async function openCollected(page) {
  await page.click('#cmp-mnav [data-pnav="export"]');
  /* #935：記録の面をもう開いているときは「記録を開く」が無い（書き出しの一覧だけ）。パネルを閉じれば記録の面 */
  await page.waitForSelector('#cmp-export h2');
  if (await page.evaluate(() => !!document.querySelector('#cmp-main > .cmp-pane[data-unit="collected"]') && !document.querySelector('#cmp-export [data-exp="coll"]'))) await page.click('#cmp-export [data-act="export-close"]');
  else await page.locator('#cmp-export [data-exp="coll"]').first().click();
  await page.waitForTimeout(300);
}
/* #923：スマホ幅の「用例を調べる」「もう少し見る」は新しいタブで開く（#930：PC は本体を押すとこの画面の4つ目の面なので、そのまま押せる）。結果・語の詳細の中身を確かめる検査は、
   行き先（openEntry）を同じタブで呼んで読む。リンクそのもの（新しいタブ・行き先の URL）は verify-prep-dict-na28.cjs で確かめる */
function sameTabEntries(browser) {
  const orig = browser.newContext.bind(browser);
  browser.newContext = async (opts) => {
    const ctx = await orig(opts);
    await ctx.addInitScript(() => {
      window.addEventListener('click', (e) => {
        const a = e.target.closest && e.target.closest('a[target="_blank"][data-lk="run-token"], a[target="_blank"][data-word="open"]');
        if (!a) return;
        e.preventDefault(); e.stopPropagation();
        window.__compare.openEntry(a.dataset.vid, a.dataset.word ? 'word' : 'use');
      }, true);
    });
    return ctx;
  };
  return browser;
}
module.exports = { sameTabEntries, mob, pcTab, openTab, closeTab, openLookup, closeLookup, openCollected, openCond, enterLookup, openFold, lkClick, runSel, DT };
