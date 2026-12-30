/**
 * export-tab.cjs — 「書き出す」をテストから開く共通の手順（#954：書き出しは新しいタブで開く。入口は PC のヘッダー右端のアイコンと、スマホの下部ナビの1つずつ）
 *   openExport(page)        利用者と同じように押し、開いた新しいタブを返す（元の画面はそのまま残る）
 *   closeExport(tab)        新しいタブを閉じ、元の画面を返す
 *   exportHere(page)        同じタブで書き出しの画面へ移る（新しいタブで開くことを確かめない検査が、記録の面などへ進むため）
 */
'use strict';
const LINK = '#cmp-mnav [data-pnav="export"]:visible, #cmp-bar [data-act="export"]:visible';
const T = { timeout: 25000 };
const shown = (page) => page.waitForSelector('#cmp-export .cmp-exp-h', T);
async function openExport(page) {
  const [tab] = await Promise.all([page.context().waitForEvent('page', T), page.locator(LINK).first().click(T)]);
  tab.errors = page.errors || [];
  /* 模擬の用意（addInitScript）は、開いた直後の空のページでも走り、そこでは保存領域を使えない。画面のエラーではないので数えない */
  tab.on('pageerror', (e) => { if (!/Storage' property from 'Window': Access is denied for this document/.test(e.message)) tab.errors.push(e.message); });
  tab.opener0 = page;
  await tab.waitForLoadState();
  await shown(tab);
  return tab;
}
async function closeExport(tab) {
  const page = tab.opener0;
  await tab.close();
  await page.bringToFront();
  await page.waitForTimeout(300);
  return page;
}
async function exportHere(page) {
  const href = await page.locator(LINK).first().getAttribute('href', T);
  await page.evaluate((h) => history.pushState(null, '', h), href);
  await page.reload();
  await shown(page);
}
/* 書き出しの画面の「記録を開く」→ 同じタブが、記録を開いた箇所の画面になる */
async function recordHere(page) {
  if (!(await page.$('#cmp-export'))) await exportHere(page);
  await page.locator('#cmp-export [data-exp="coll"]').first().click(T);
  await page.waitForFunction(() => !document.querySelector('#cmp-export') && window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane[data-unit="collected"]') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(400);
}
module.exports = { openExport, closeExport, exportHere, recordHere };
