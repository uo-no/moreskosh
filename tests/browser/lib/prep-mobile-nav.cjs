/**
 * prep-mobile-nav.cjs — FishGate（/prep）の面の切り替えをテストから行う共通の手順（キュー #775）
 *
 * スマホ幅では、検索・比較・関連・辞書は「読む」の切り替えの帯から開くパネル、記録の面は「書き出す」のシートの「記録を開く」。
 * PC 幅では、右の面のタブ［比較｜関連｜辞書｜検索］（#901。本文はいつも中央に見えている）。幅を見て、利用者と同じ操作（押す）で切り替える。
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
/* 検索を開く・離れる（PC は右の面のタブを替える。右の面を閉じていれば開いてから） */
async function pcTab(page, id) {
  if (!(await page.locator('.cmp-pane[data-insp]').count())) await page.click('[data-act="add-pane"]');
  await page.locator(`.cmp-itab[data-itab="${id}"]`).click();
}
async function openLookup(page) { if (await mob(page)) await openTab(page, 'lookup'); else await pcTab(page, 'lookup'); }
async function closeLookup(page) { if (await mob(page)) await closeTab(page); else await pcTab(page, 'cmp'); }
/* 記録の面（スマホ幅）：書き出す → 記録を開く */
async function openCollected(page) {
  await page.click('#cmp-mnav [data-pnav="export"]');
  await page.locator('#cmp-export [data-exp="coll"]').first().click();
  await page.waitForTimeout(300);
}
module.exports = { pcTab, openTab, closeTab, openLookup, closeLookup, openCollected };
