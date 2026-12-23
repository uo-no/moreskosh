/**
 * open-mine.cjs — FishGate の「自分の訳文を取り込む」（入力のポップアップ）を、利用者と同じ道で開く。
 * #771 で入口は記録タブの「自分の訳文を取り込む」1つになった（本文の「表示するもの」のメニューからは外した）。
 * PC は右の欄の「記録」タブ（閉じていれば右の欄を開く）、スマホ幅は下部ナビの「書き出す」→「記録を開く」を通る（#775）。
 */
'use strict';
const { openCollected } = require('./prep-mobile-nav.cjs');
async function openRecord(page) {
  const vis = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((x) => x.getClientRects().length), sel);
  if (await vis('.cmp-coll-form')) return;
  if (await vis('#cmp-mnav [data-pnav="export"]')) await openCollected(page);
  else {
    if (!(await vis('[data-itab="collected"]'))) await page.click('[data-act="add-pane"]');
    if (await vis('[data-itab="collected"]')) await page.click('[data-itab="collected"]');   /* 旧約の右の欄は記録だけで、タブが無い */
  }
  await page.waitForSelector('.cmp-coll-form', { timeout: 10000 });
}
async function openMine(page) {
  await openRecord(page);
  await page.click('[data-coll="mine"]');
}
module.exports = { openRecord, openMine };
