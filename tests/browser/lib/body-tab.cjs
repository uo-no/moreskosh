/* FishGate の PC の本文の列を操作する共通の手順（キュー #966：本文タブと「翻訳を追加」）。col＝列の id */
'use strict';
const P = (col) => `.cmp-pane[data-col="${col}"]`;
const VIEWS = ['wo', 'da'];   /* 語順・文の構造は帯の切り替え */

/* 読むものを v にする（翻訳・原語は「翻訳を追加」の一覧から。タブにあれば切り替わる） */
async function pickBody(page, v, col = 'read') {
  if (VIEWS.includes(v)) {
    const b = `${P(col)} [data-act="bt-view"][data-k="${v}"]`;
    if ((await page.getAttribute(b, 'aria-pressed')) !== 'true') await page.click(b);
    return;
  }
  await page.click(`${P(col)} [data-act="bt-add"]`);
  await page.click(`.cmp-addm [data-v="${v}"]`);
}
/* いま読んでいるもの（本文の列が無い画面では null） */
const bodyNow = (page, col = 'read') => page.evaluate((c) => {
  const p = document.querySelector(`.cmp-pane[data-col="${c}"]`);
  const b = p && (p.querySelector('[data-act="bt-view"][aria-pressed="true"]') || p.querySelector('.cmp-bt.on [data-act="bt"]'));
  return b ? b.dataset.k : null;
}, col);
/* 「翻訳を追加」の一覧に出るもの（[値, 表示名]） */
async function bodyChoices(page, col = 'read') {
  await page.click(`${P(col)} [data-act="bt-add"]`);
  const out = await page.$$eval('.cmp-addm [data-act="bt-pick"]', (a) => a.map((b) => [b.dataset.v, b.querySelector('span').textContent]));
  await page.keyboard.press('Escape');
  return out;
}
module.exports = { pickBody, bodyNow, bodyChoices };
