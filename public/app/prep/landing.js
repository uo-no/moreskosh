/*
 * landing.js — FishGate 入口ページ（/prep）のスクロールで現れる動き（キュー #650・#655）
 *
 * 見せ方だけの部品。文面・リンク・機能には触れない。
 *   - prefers-reduced-motion: reduce のとき、または IntersectionObserver が無いときは何もしない（全部そのまま見える）。
 *   - それ以外では html に .fg-motion を付け、.fg-r（文字の塊・見本の板）と .fg-stage（ワークスペースの画面）が画面に入ったら .fg-on を付ける。
 *     見た目（ふわっと上がる・画面が起き上がる・横棒が伸びる）は prep-page.html の CSS が持つ。一度現れたら戻さない。
 *   - #655：[data-count] の数（λόγος の 330）は、画面に入ったときに 0 から繰り上がる。HTML には最初から最終値が書いてあり、
 *     繰り上がりの後も最終値に戻す（JS が無い・reduce のときは最終値のまま）。
 */
(function () {
  'use strict';
  if (!('IntersectionObserver' in window)) return;
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (mq && mq.matches) return;
  const els = document.querySelectorAll('.fg-r, .fg-stage');
  if (!els.length) return;
  document.documentElement.classList.add('fg-motion');
  const counts = [];
  const countUp = (el) => {
    const to = Number(el.dataset.count);
    if (!Number.isFinite(to) || el.dataset.counted) return;
    el.dataset.counted = '1';
    const t0 = performance.now(), dur = 1400;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      el.textContent = String(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1 && !el.dataset.stop) requestAnimationFrame(step); else el.textContent = String(to);
    };
    requestAnimationFrame(step);
    counts.push(el);
  };
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('fg-on');
      e.target.querySelectorAll('[data-count]').forEach(countUp);
      io.unobserve(e.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  els.forEach((el) => io.observe(el));
  /* 途中で「視差効果を減らす」に切り替えられたら、すぐに全部を出して止める */
  if (mq && mq.addEventListener) mq.addEventListener('change', (ev) => {
    if (!ev.matches) return;
    io.disconnect();
    els.forEach((el) => el.classList.add('fg-on'));
    document.querySelectorAll('[data-count]').forEach((el) => { el.dataset.stop = '1'; el.textContent = el.dataset.count; });
    document.documentElement.classList.remove('fg-motion');
  });
})();
