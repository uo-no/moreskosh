'use strict';
/* #941：PC の箇所は、ヘッダーの箇所名を押して開くシートで選ぶ。書→章→節の順に押して「開く」。
   指定しないもの（book・ch）は今のまま。from が無ければ章全体、to が無ければ1節 */
module.exports = async function pickPlace(page, { book, ch, from, to } = {}) {
  await page.locator('#cmp-bar .cmp-barplace:visible, #cmp-pn [data-act="place"]:visible').first().click();   /* スマホ幅は下の帯の箇所名 */
  const pk = '#cmp-place ';
  if (book) {
    await page.click(pk + '.cmp-pk-step[data-v="book"]');
    if (!(await page.locator(pk + `[data-act="pk-book"][data-v="${book}"]`).count())) await page.click(pk + '.cmp-pk-part:not(.on)');   /* #944：旧約と新約は切り替え */
    await page.click(pk + `[data-act="pk-book"][data-v="${book}"]`);
  }
  if (ch != null) {
    await page.click(pk + '.cmp-pk-step[data-v="ch"]');
    await page.click(pk + `[data-act="pk-ch"][data-v="${ch}"]`);
  }
  if (from != null) {
    await page.click(pk + '.cmp-pk-step[data-v="v"]');
    /* 今の範囲が選ばれていても、最初の押下が起点になる */
    await page.click(pk + `[data-act="pk-v"][data-v="${from}"]`);
    if (to != null && to !== from) await page.click(pk + `[data-act="pk-v"][data-v="${to}"]`);
  }
  await page.click(pk + '[data-act="pk-go"]');
};
