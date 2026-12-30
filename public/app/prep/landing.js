/*
 * landing.js — FishGate 入口ページ（/prep）のスクロールで現れる動き（キュー #650・#655）
 *
 * 見せ方だけの部品。文面・リンク・機能には触れない。
 *   - #735：上部の帯の「FishGate」は、冒頭の製品名が見えている間は隠す（動きの設定に関係なく。JS が無ければ常に出る）。
 *   - prefers-reduced-motion: reduce のとき、または IntersectionObserver が無いときは何もしない（全部そのまま見える）。
 *   - それ以外では html に .fg-motion を付け、.fg-r（文字の塊・段）が画面に入ったら .fg-on を付ける。一度現れたら戻さない。
 */
(function () {
  'use strict';
  if (!('IntersectionObserver' in window)) return;
  const h1 = document.querySelector('.fg-hero h1');
  if (h1) {
    document.documentElement.classList.add('fg-js');
    new IntersectionObserver((es) => { document.documentElement.classList.toggle('fg-top-on', !es[0].isIntersecting); }, { rootMargin: '-48px 0px 0px 0px' }).observe(h1);
  }
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (mq && mq.matches) return;
  const els = document.querySelectorAll('.fg-r');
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
