#!/usr/bin/env node
/**
 * verify-prep-yellow.cjs — FishGate 黄色版の色の確認（キュー #744）
 *
 *   - Y1 トークンの組み合わせ（本文・副文・注記・見出し・ボタン文字 × 各地）のコントラストが 4.5:1 以上。
 *   - Y2 画面（LP・はじめの3問・ホーム・読む本文・調べる・記録する・ログイン案内）の見えている文字すべてが 4.5:1 以上（大きい文字は 3:1）。
 *       LP の見本画面（.fg-panel の中）は実物のまま置くので対象外。
 *   - Y3 面の大部分は中立色（地・カード・帯を黄色で塗らない）、本文は黒に近い色、見出し・段階番号は濃い琥珀色、主ボタンは黄土色。
 *   - Y4 375・390・1280・1366px で横にはみ出さない。
 *   - Y5 読書画面（/）と Greekn（/search）には黄色版を当てない。LP の見本画面の中の色は無彩色のまま。
 * 使い方: node tests/browser/verify-prep-yellow.cjs [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openLookup, closeLookup, openCollected } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { signInContext } = require('./lib/account-session.cjs');

const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* ページ内で動く監査：見えている文字の色と、その下に重なる地の色（グラデーションは全ての色のうち最も悪いもの） */
function audit() {
  const parse = (s) => { let m = /^rgba?\(([^)]+)\)/.exec(s); if (m) { const v = m[1].split(/[, /]+/).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; } m = /^color\(srgb ([^)]+)\)/.exec(s); if (m) { const v = m[1].split(/[ /]+/).map(Number); return [v[0] * 255, v[1] * 255, v[2] * 255, v.length > 3 ? v[3] : 1]; } return null; };
  const over = (top, bot) => [0, 1, 2].map((i) => top[i] * top[3] + bot[i] * (1 - top[3])).concat(1);
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const stops = (img) => (img.match(/rgba?\([^)]+\)/g) || []).map(parse).filter((c) => c[3] >= 0.9);
  const bgs = (el) => {
    const chain = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e); const c = parse(cs.backgroundColor);
      const g = /gradient/.test(cs.backgroundImage) && cs.webkitBackgroundClip !== 'text' ? stops(cs.backgroundImage) : [];
      if (g.length) { chain.push({ g }); if (g.length > 1) break; }
      if (c && c[3] > 0) { chain.push({ c }); if (c[3] >= 1) break; }
    }
    let cur = [[255, 255, 255, 1]];
    for (const layer of chain.reverse()) cur = layer.g ? layer.g : cur.map((b) => over(layer.c, b));
    return cur;
  };
  const low = []; let n = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.fg-panel, [disabled], [aria-disabled="true"], [aria-hidden="true"], .fg-bgword, .fg-bgword2, svg, option')) continue;
    const own = [...el.childNodes].some((t) => t.nodeType === 3 && t.textContent.trim());
    if (!own || !el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible') continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    let fgs = [parse(cs.color)];
    const clip = el.closest('.fg-grad, .fg-gradw');
    if (clip) fgs = stops(getComputedStyle(clip).backgroundImage);
    const size = parseFloat(cs.fontSize); const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
    let worst = 99;
    for (const bg of bgs(clip ? clip.parentElement : el)) for (const fg of fgs) worst = Math.min(worst, ratio(over(fg, bg), bg));
    n += 1;
    if (worst < (large ? 3 : 4.5)) low.push(`${el.tagName}.${el.className}「${el.textContent.trim().slice(0, 16)}」${worst.toFixed(2)}`);
  }
  /* 黄色い面（主ボタンより大きい範囲を色で塗っている所）。見本画面の中と、端末の再現は除く */
  const yellow = [];
  for (const el of document.querySelectorAll('body, body *')) {
    if (el.closest('.fg-panel, svg, img, input, a.fg-btn, .st-btn, .cmp-btn-primary, .cmp-gate-btn, .fg-dark') || !el.getClientRects().length) continue;
    const c = parse(getComputedStyle(el).backgroundColor);
    const r = el.getBoundingClientRect();
    if (c && c[3] > 0.5 && c[0] > 180 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) > 12 && r.width * r.height > 20000) yellow.push(`${el.tagName}.${el.className} ${c.slice(0, 3).join(',')}`);
  }
  const h = [...document.querySelectorAll('h1, h2, h3')].filter((e) => e.getClientRects().length && !e.closest('.fg-panel, .fg-dark') && !e.querySelector('.fg-grad') && !e.matches('.fg-grad')).map((e) => getComputedStyle(e).color);
  return { n, low: [...new Set(low)], yellow: [...new Set(yellow)], text: getComputedStyle(document.body).color, h: [...new Set(h)], bg: getComputedStyle(document.body).backgroundColor, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const AMBER = 'rgb(117, 70, 0)';
    const FACE = ['rgb(249, 248, 246)', 'rgb(253, 253, 252)'];   /* 白に近い中立色 */
    const open = async (vp, url, signed) => {
      const ctx = await browser.newContext({ viewport: vp, reducedMotion: 'reduce' });
      if (signed) await signInContext(ctx);
      const page = await ctx.newPage();
      await page.goto(base + url, { waitUntil: 'networkidle' });
      return { ctx, page };
    };
    const inspect = async (page, label, key, heads = [AMBER]) => {
      await page.waitForTimeout(400);
      const a = await page.evaluate(audit);
      check(`Y2 ${label}：文字のコントラスト（${a.n} 要素）`, a.n > 3 && a.low.length === 0, a.low.slice(0, 6).join(' ／ '));
      check(`Y3 ${label}：地は中立色で黄色い面なし、本文は黒に近く、見出しは琥珀色`, FACE.includes(a.bg) && a.yellow.length === 0 && a.text === 'rgb(31, 29, 26)' && a.h.every((c) => heads.includes(c)), `${a.bg} ${a.text} h=${a.h.join()} ${a.yellow.slice(0, 5).join(' ／ ')}`);
      check(`Y4 ${label}：横にはみ出さない`, a.over <= 1, String(a.over));
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${key}.png`), fullPage: key.startsWith('lp') }); }
    };

    for (const [w, h] of [[375, 812], [390, 844], [1280, 860], [1366, 768]]) {
      const vp = { width: w, height: h };
      const sp = w <= 760;
      let s = await open(vp, '/prep');
      await inspect(s.page, `LP ${w}`, `lp-${w}`);
      const btn = await s.page.$eval('a.fg-btn', (e) => getComputedStyle(e).backgroundColor);
      check(`Y3 LP ${w}：主ボタンは黄土色`, btn === 'rgb(134, 97, 15)', btn);
      const num = await s.page.$$eval('.fg-step h3', (els) => els.map((e) => getComputedStyle(e, '::before').color));
      check(`Y3 LP ${w}：段階番号は濃い琥珀色`, num.length === 3 && num.every((c) => c === AMBER), num.join());
      const mock = await s.page.$eval('.fg-win', (e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color].join(' '));
      check(`Y5 LP ${w}：見本画面の色は実物のまま（着色しない）`, mock === 'rgb(250, 250, 250) rgb(26, 26, 26)', mock);
      await s.ctx.close();

      s = await open(vp, '/prep/start');
      await s.page.waitForSelector('.st-opt, .st-btn');
      await inspect(s.page, `はじめの3問 ${w}`, `start-${w}`);
      await s.ctx.close();

      s = await open(vp, '/prep/home', true);
      await s.page.waitForFunction(() => !document.getElementById('dsh-in').hidden, null, { timeout: 20000 });
      await inspect(s.page, `ホーム ${w}`, `home-${w}`);
      await s.ctx.close();

      s = await open(vp, '/prep/jhn/1-1-3', true);
      await s.page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
      await s.page.waitForTimeout(800);
      await inspect(s.page, `読む（本文） ${w}`, `read-${w}`);
      await openLookup(s.page);
      await s.page.waitForTimeout(800);
      await inspect(s.page, `調べる ${w}`, `lookup-${w}`);
      await closeLookup(s.page);
      await s.page.waitForTimeout(500);
      if (sp) await openCollected(s.page); else await s.page.click('.cmp-side [data-side-act="rec"]');
      await s.page.waitForTimeout(800);
      await inspect(s.page, `記録する ${w}`, `record-${w}`, sp ? [AMBER] : [AMBER, 'rgb(31, 29, 26)']);   /* #930：PC のワークスペースの見出しは本文と同じ黒 */
      await s.ctx.close();

      s = await open(vp, '/prep/jhn/1-1-3');
      await s.page.waitForSelector('[data-gate-login]', { timeout: 20000 });
      await inspect(s.page, `ログイン案内 ${w}`, `gate-${w}`);
      await s.ctx.close();
    }

    /* Y1：トークンの組み合わせ（画面に今出ていない状態の分もまとめて保証する） */
    const t = await open({ width: 1280, height: 800 }, '/prep');
    const pairs = await t.page.evaluate(() => {
      const v = (n) => getComputedStyle(document.documentElement).getPropertyValue(`--fg-y-${n}`).trim();
      const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (a, b) => { const [x, y] = [lum(v(a)), lum(v(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const out = [];
      for (const fg of ['text', 'text-sub', 'text-hint', 'heading']) for (const bg of ['bg', 'face', 'card', 'panel']) out.push([`${fg}/${bg}`, ratio(fg, bg)]);
      for (const bg of ['ochre', 'ochre-hover', 'heading']) out.push([`on-ochre/${bg}`, ratio('on-ochre', bg)]);
      for (const fg of ['night-text', 'night-sub']) out.push([`${fg}/night`, ratio(fg, 'night')]);
      return out;
    });
    const low = pairs.filter(([, r]) => !(r >= 4.5));
    check(`Y1 トークンの組み合わせ ${pairs.length} 通りが 4.5:1 以上`, low.length === 0, low.map(([k, r]) => `${k} ${r.toFixed(2)}`).join(' ／ ') || `最小 ${Math.min(...pairs.map((p) => p[1])).toFixed(2)}`);
    await t.ctx.close();

    for (const p of ['/', '/search']) {
      const s = await open({ width: 1280, height: 800 }, p);
      const r = await s.page.evaluate(() => ({ cls: document.documentElement.classList.contains('fg-yellow'), css: !!document.querySelector('link[href*="fishgate.css"]'), bg: getComputedStyle(document.body).backgroundColor }));
      check(`Y5 ${p}：黄色版を当てていない`, !r.cls && !r.css && !/249, 248, 246|253, 253, 252/.test(r.bg), JSON.stringify(r));
      await s.ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(`\n${results.filter(Boolean).length}/${results.length} PASS`);
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
