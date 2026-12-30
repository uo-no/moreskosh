#!/usr/bin/env node
/**
 * verify-visual.cjs — 主要画面の見た目を基準画像と比べる（キュー #782）。使い方と基準画像の更新手順は docs/testing.md。
 *
 *   npm run test:visual            基準画像と比べる（違えば FAIL。test-results/visual/ に今の画像と差分を出す）
 *   npm run test:visual:update     基準画像を撮り直す（意図して見た目を変えたときだけ）
 *   どちらも Playwright の公式イメージの中で実行する（tests/browser/run-in-docker.sh。手元と CI で描画が一致する）。
 *   ONLY=read,lp を付けると、その画面だけを撮る。
 *
 * 比較は画素ごと。外部の画像比較ライブラリは使わず、Chromium の canvas で読み比べる（1画面ぶんずつ）。
 */
'use strict';
const { exportHere } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, openPage, settle } = require('./lib/screen-env.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const BASELINE = path.join(__dirname, '..', 'visual-baseline');
const OUT = path.join(ROOT, 'test-results', 'visual');
const UPDATE = process.argv.includes('--update');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const CHANNEL_TOLERANCE = 16;   /* 1画素の色の差（0–255）がこれ以下は同じとみなす */
const MAX_DIFF_PIXELS = 60;     /* 違う画素がこの数を超えたら FAIL */

const workspaceReady = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 60000 });

const SCREENS = [
  { id: 'home', url: '/', ready: (p) => p.waitForSelector('body', { timeout: 60000 }) },
  { id: 'read', url: '/JHN/3', ready: (p) => p.waitForSelector('.jp-text .ja-seg', { timeout: 60000 }) },
  { id: 'search', url: '/ja/search?word1=' + encodeURIComponent('ἀγαπητός'), ready: (p) => p.waitForFunction(() => document.querySelector('.hit-open-btn-lg'), null, { timeout: 90000 }) },
  { id: 'lp', url: '/prep', ready: (p) => p.waitForSelector('#faq', { timeout: 60000 }) },
  { id: 'dashboard', url: '/prep/home', login: true, ready: (p) => p.waitForFunction(() => { const r = document.getElementById('dsh-recent'); return r && !r.querySelector('.dsh-loading') && !/確かめています/.test(document.getElementById('dsh-plan').textContent); }, null, { timeout: 60000 }) },
  { id: 'workspace', url: '/prep/jhn/3-16-18', login: true, ready: workspaceReady },
  { id: 'export', url: '/prep/jhn/3-16-18', login: true, ready: workspaceReady, act: async (page, vp) => {
    await exportHere(page);   /* #954：新しいタブで開く画面 */
    await page.waitForFunction(() => { const e = document.getElementById('cmp-export'); return !!e && !!e.querySelector('[data-pex-foot] [data-pex="txt"]'); }, null, { timeout: 20000 });
  } },
  { id: 'pdf', url: '/pdf', ready: (p) => p.waitForSelector('body', { timeout: 60000 }) },
];

async function shoot(browser, base, s, vp) {
  const { ctx, page } = await openPage(browser, base, vp, { login: !!s.login });
  try {
    await page.goto(base + s.url, { waitUntil: 'load' });
    await s.ready(page);
    await settle(page);
    if (s.act) { await s.act(page, vp); await settle(page); }
    await page.mouse.move(0, 0);
    const png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
    return { png, errors: page.errors };
  } finally { await ctx.close(); }
}

/* 2枚の PNG を canvas で読み比べる。違う画素の数と、違いを赤で塗った画像を返す */
async function compare(diffPage, a, b) {
  return diffPage.evaluate(async ({ a, b, tol }) => {
    const load = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); return i; };
    const [x, y] = [await load(a), await load(b)];
    if (x.width !== y.width || x.height !== y.height) return { pixels: Infinity, note: `大きさが違う ${x.width}x${x.height} → ${y.width}x${y.height}` };
    const c = document.createElement('canvas'); c.width = x.width; c.height = x.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(x, 0, 0); const p = g.getImageData(0, 0, c.width, c.height).data;
    g.drawImage(y, 0, 0); const img = g.getImageData(0, 0, c.width, c.height); const q = img.data;
    let pixels = 0;
    for (let i = 0; i < p.length; i += 4) {
      const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2]));
      if (d > tol) { pixels++; q[i] = 255; q[i + 1] = 0; q[i + 2] = 0; }
      else { q[i] = 255 - (255 - q[i]) / 4; q[i + 1] = 255 - (255 - q[i + 1]) / 4; q[i + 2] = 255 - (255 - q[i + 2]) / 4; }
    }
    g.putImageData(img, 0, 0);
    return { pixels, diff: c.toDataURL('image/png').split(',')[1] };
  }, { a: a.toString('base64'), b: b.toString('base64'), tol: CHANNEL_TOLERANCE });
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const diffPage = await (await browser.newContext()).newPage();
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  if (UPDATE) fs.mkdirSync(BASELINE, { recursive: true });
  let fail = 0, n = 0;
  try {
    for (const s of SCREENS.filter((x) => !ONLY.length || ONLY.includes(x.id))) {
      for (const vp of ['sp', 'pc']) {
        const name = `${s.id}-${vp}`;
        const ref = path.join(BASELINE, name + '.png');
        n++;
        let r;
        try { r = await shoot(browser, base, s, vp); }
        catch (e) { fail++; console.log(`FAIL  ${name}  — 画面を開けない：${e.message.split('\n')[0]}`); continue; }
        if (r.errors.length) { fail++; console.log(`FAIL  ${name}  — ページのエラー：${r.errors.join(' | ')}`); continue; }
        if (UPDATE) { fs.writeFileSync(ref, r.png); console.log(`WROTE ${name}`); continue; }
        if (!fs.existsSync(ref)) { fail++; fs.writeFileSync(path.join(OUT, name + '.actual.png'), r.png); console.log(`FAIL  ${name}  — 基準画像が無い`); continue; }
        const c = await compare(diffPage, fs.readFileSync(ref), r.png);
        if (c.pixels <= MAX_DIFF_PIXELS) { console.log(`PASS  ${name}  — 違う画素 ${c.pixels}`); continue; }
        fail++;
        fs.writeFileSync(path.join(OUT, name + '.actual.png'), r.png);
        if (c.diff) fs.writeFileSync(path.join(OUT, name + '.diff.png'), Buffer.from(c.diff, 'base64'));
        console.log(`FAIL  ${name}  — ${c.note || `違う画素 ${c.pixels}`}（test-results/visual/${name}.*.png）`);
      }
    }
  } finally { await browser.close(); srv.close(); }
  console.log(`\n${n - fail}/${n} ${UPDATE ? '枚を書いた' : 'PASS'}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
