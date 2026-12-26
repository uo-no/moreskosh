/**
 * record-sheet.cjs — 「＋ 記録する」のポップアップの操作（キュー #883）。どの入口でも、押した後に「保存」を押すまで記録されない。
 * saveSheet(page)：開いているポップアップの「保存」を押し、閉じるまで待つ（memo を渡すとメモを書いてから）
 */
'use strict';
const SHEET = '.cmp-memo:not([hidden])';
async function saveSheet(page, memo) {
  await page.waitForSelector(`${SHEET} [data-memo="save"]`, { timeout: 15000 });
  if (memo != null) await page.fill(`${SHEET} textarea`, memo);
  await page.click(`${SHEET} [data-memo="save"]`);
  await page.waitForFunction((s) => !document.querySelector(s), SHEET, { timeout: 8000 }).catch(() => {});
}
module.exports = { SHEET, saveSheet };
