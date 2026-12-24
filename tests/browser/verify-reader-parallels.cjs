#!/usr/bin/env node
/**
 * verify-reader-parallels.cjs — 緑版（読書モード）の節パネル「並行箇所」（#86 を #685 で最小表示に位置づけ直したもの）のブラウザ検証
 *
 *   G1. MAT 27:61 を選ぶと、節パネルに折りたたみ「並行箇所」が1つだけ出る（「関連する箇所」との二重表示なし）。中身は箇所名だけ
 *       （本文の冒頭・語の対応・相互参照は出さない）。UBS の出典行
 *   G2. FishGate への導線が1行（/prep/mat/27-61）
 *   G3. 箇所名を押すと読書モードのままその箇所へ移る（MRK 15）
 *   G4. 並行箇所の無い節（MAT 27:62）では何も出さない
 *   G5. スマホ幅でも同じ（並行箇所の折りたたみ1つ・FishGate の導線1行）
 *   G6. 底本に無い節（MAT 18:11）のパネルは「底本に含まれない」の文と並行箇所を出す（#821。PC・スマホ幅）
 *   あわせて：ページのエラーなし
 *
 * 実行：node tests/browser/verify-reader-parallels.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };

async function openVerse(page, base, ch, v) {
  await page.goto(`${base}/?book=MAT&ch=${ch}`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector(`.verse-block[data-vnum="${v}"]`, { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.evaluate((n) => document.querySelector(`.verse-block[data-vnum="${n}"]`).click(), v);
  await page.waitForTimeout(1500);
}
const panelState = (page) => page.evaluate(() => {
  const dets = [...document.querySelectorAll('details.rel-passages')].filter((d) => d.offsetParent !== null || d.closest('[hidden]') === null);
  const d = dets[0];
  if (d && !d.open) d.open = true;
  const labels = [...document.querySelectorAll('summary')].map((s) => s.textContent.trim());
  return {
    n: dets.length,
    summary: d ? d.querySelector('summary').textContent.trim() : '',
    refs: d ? [...d.querySelectorAll('.rel-ref')].map((a) => a.textContent.trim()) : [],
    fg: d ? [...d.querySelectorAll('.rel-fg a')].map((a) => a.getAttribute('href')) : [],
    src: d ? (d.querySelector('.rel-source') || {}).textContent || '' : '',
    extra: d ? !!d.querySelector('.cmp-link-t, .cmp-pl-w, .cmp-xr') : false,
    oldLabel: labels.some((t) => /関連する箇所/.test(t)),
  };
});

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  for (const [vpName, vp] of [['pc', { width: 1366, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp, locale: 'ja-JP', deviceScaleFactor: SHOTS ? 2 : 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openVerse(page, base, 27, 61);
    const s = await panelState(page);
    check(`G1 ${vpName}：「並行箇所」の折りたたみが1つ（「関連する箇所」は無い）`, s.n === 1 && s.summary === '並行箇所' && !s.oldLabel, `n=${s.n} ${s.summary}`);
    check(`G1 ${vpName}：箇所名だけ（マルコ15:47・ルカ23:55）`, s.refs.some((r) => /15:47$/.test(r)) && s.refs.some((r) => /23:55$/.test(r)) && !s.extra, s.refs.join(' / '));
    check(`G1 ${vpName}：UBS の出典行`, /UBS Parallel Passage Database/.test(s.src), s.src);
    check(`G2 ${vpName}：FishGate への導線が1行`, s.fg.length === 1 && s.fg[0] === '/prep/mat/27-61', s.fg.join(','));
    await page.evaluate(() => { const d = document.querySelector('details.rel-passages'); if (d) d.scrollIntoView({ block: 'center' }); });
    await page.waitForTimeout(300);
    await shot(page, `reader-${vpName}-parallels`);
    if (vpName === 'pc') {
      await page.evaluate(() => [...document.querySelectorAll('details.rel-passages .rel-ref')].find((a) => /15:47$/.test(a.textContent)).click());
      await page.waitForTimeout(2500);
      const u = new URL(page.url());
      const blocks = await page.$$eval('.verse-block', (bs) => bs.length);
      check('G3 箇所名を押すと読書モードのままその箇所へ（/MRK/15/47）', u.pathname === '/MRK/15/47' && blocks > 0, `${u.pathname} blocks=${blocks}`);
      await openVerse(page, base, 27, 62);
      const s2 = await panelState(page);
      check('G4 並行箇所の無い節（27:62）では何も出さない', s2.n === 0, `n=${s2.n}`);
    }
    await openVerse(page, base, 18, 11);
    const s3 = await panelState(page);
    const emptyText = await page.evaluate(() => { const p = document.querySelector('#word-list-view > p, #mobile-inspector-area > p'); return p ? p.textContent.trim() : ''; });
    check(`G6 ${vpName}：底本に無い節は「底本に含まれない」の文`, /ギリシャ語底本（SBLGNT）に含まれない/.test(emptyText), emptyText);
    check(`G6 ${vpName}：底本に無い節でも並行箇所が出る（ルカ19:10）`, s3.n === 1 && s3.refs.some((r) => /19:10$/.test(r)), `n=${s3.n} ${s3.refs.join(' / ')}`);
    check(`${vpName}：ページのエラーなし`, !errors.length, errors.join(' | '));
    await ctx.close();
  }
  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
