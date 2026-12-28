/**
 * prep-word-detail.cjs — FishGate の語の詳細（#922）をテストから開いて読む共通の手順
 *
 * 入口は、辞書で開いた語の「もう少し見る」だけ。利用者と同じように押して開く。
 * PC は4つ目の面（ほかの語を選ぶと追いかける）、スマホ幅は辞書と入れ替わる（「← 戻る」で辞書へ）。
 */
'use strict';
const { openLookup } = require('./prep-mobile-nav.cjs');
const WD = '.cmp-pane[data-unit="word"]';
const OPEN = '.cmp-card.is-open [data-word="open"]';
/* その語の中身が出るまで待つ（読み込み中に別の語へ替わっていないことも、data-v で分かる） */
const wordReady = (page, vid) => page.waitForFunction(([s, v]) => { const b = document.querySelector(s + ' .cmp-body'); return !!b && b.dataset.v === v && !b.querySelector('.cmp-loading'); }, [WD, vid], { timeout: 30000 });
/* 選んでいる語（vid を渡せばその語）の詳細を開く。もう出ていれば何もしない */
async function openWord(page, vid) {
  if (vid) await page.evaluate((v) => { if (window.__compare.state.selVid !== v) window.__compare.selectToken(v); }, vid);
  if (!(await page.locator(WD).count())) {
    if (!(await page.locator('.cmp-card').count())) await openLookup(page);   /* 辞書のタブを開く */
    await page.locator('.cmp-card').first().waitFor({ timeout: 20000 });
    if (!(await page.locator('.cmp-card.is-open').count())) await page.locator('.cmp-card.is-sense > .cmp-card-h').first().click();
    await page.locator(OPEN).first().click();
  }
  await wordReady(page, vid || await page.evaluate(() => window.__compare.state.selVid));
}
/* 節の語を1つずつ開き、sel に当たる要素を fn で読んで1つの配列に並べる（PC 幅。語の詳細は1語ずつなので） */
async function readWords(page, verse, sel, fn) {
  const vids = await page.evaluate((v) => { const r = window.__compare.state.range, n = v || Number(r[0].verse); return r.filter((t) => Number(t.verse) === n).map((t) => t.verseId); }, verse || 0);
  const out = [];
  for (const v of vids) { await openWord(page, v); out.push(...await page.$$eval(`${WD} ${sel}`, fn)); }
  return out;
}
module.exports = { WD, OPEN, wordReady, openWord, readWords };
