/*
 * landing.js — FishGate 入口ページ（/prep）のスクロールで現れる動き（キュー #650）
 *
 * 見せ方だけの部品。文面・リンク・機能には触れない。
 *   - prefers-reduced-motion: reduce のとき、または IntersectionObserver が無いときは何もしない（全部そのまま見える）。
 *   - それ以外では html に .fg-motion を付け、.fg-r（文字の塊）と .fg-stage（作業台の黒い島）が画面に入ったら .fg-on を付ける。
 *     見た目（ふわっと上がる・島が起き上がる）は prep-page.html の CSS が持つ。一度現れたら戻さない。
 */
(function () {
  'use strict';
  if (!('IntersectionObserver' in window)) return;
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (mq && mq.matches) return;
  const els = document.querySelectorAll('.fg-r, .fg-stage');
  if (!els.length) return;
  document.documentElement.classList.add('fg-motion');
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('fg-on');
      io.unobserve(e.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  els.forEach((el) => io.observe(el));
  /* 途中で「視差効果を減らす」に切り替えられたら、すぐに全部を出して止める */
  if (mq && mq.addEventListener) mq.addEventListener('change', (ev) => {
    if (!ev.matches) return;
    io.disconnect();
    els.forEach((el) => el.classList.add('fg-on'));
    document.documentElement.classList.remove('fg-motion');
  });
})();
