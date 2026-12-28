/**
 * open-mine.cjs — FishGate の「自分の訳文を取り込む」（入力のポップアップ）を、利用者と同じ道で開く。
 * #771 で入口は記録タブの「自分の訳文を取り込む」1つになった（本文の「比較する翻訳」のメニューからは外した）。
 * PC は左の面「この箇所の備え」の「記録」（#901。右の面に一覧が開く）、スマホ幅は下部ナビの「書き出す」→「記録を開く」を通る（#775）。
 */
'use strict';
const { openCollected } = require('./prep-mobile-nav.cjs');
async function openRecord(page) {
  const vis = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((x) => x.getClientRects().length), sel);
  if (await vis('.cmp-coll-form')) return;
  if (await vis('#cmp-mnav [data-pnav="export"]')) await openCollected(page);
  else await page.click('.cmp-side [data-side-act="rec"]');
  await page.waitForSelector('.cmp-coll-form', { timeout: 10000 });
}
async function openMine(page) {
  await openRecord(page);
  await page.click('[data-coll="mine"]');
}
module.exports = { openRecord, openMine };
