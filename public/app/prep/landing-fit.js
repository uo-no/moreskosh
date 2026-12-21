/*
 * landing-fit.js — FishGate 入口ページ（/prep）の見本画面を、スマホ幅で枠ごと縮小して収める（キュー #733 追加指示）
 *
 * 見せ方だけの部品。PC の画面は横長の比率を保ったまま（設計幅 1000px）全体を縮小し、スマホの画面は丸い枠のまま縮小して重ねる。
 * 計算した倍率と高さを CSS 変数（--fg-s・--fg-ps・--fg-h・--fg-ph）として .fg-float に置くだけ。JS が無い・reduce でも動く（初期値で収まる）。
 * 広い幅（761px 以上）では何もしない（CSS 側で通常の配置）。
 */
(function () {
  'use strict';
  /* #735：上部の帯の「FishGate」は、冒頭の製品名が見えている間は隠す（JS が無ければ常に出る） */
  const h1 = document.querySelector('.fg-hero h1');
  if (h1 && 'IntersectionObserver' in window) {
    document.documentElement.classList.add('fg-js');
    new IntersectionObserver((es) => { document.documentElement.classList.toggle('fg-top-on', !es[0].isIntersecting); }, { rootMargin: '-48px 0px 0px 0px' }).observe(h1);
  }
  const float = document.querySelector('.fg-float');
  if (!float) return;
  const stage = float.querySelector('.fg-stage');
  const phone = float.querySelector('.fg-phone');
  const pcfit = float.querySelector('.fg-pcfit');
  if (!stage || !phone || !pcfit) return;
  const DESIGN_W = 1000, PHONE_W = 260;
  const fit = () => {
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    if (!mobile) { float.style.removeProperty('--fg-s'); float.style.removeProperty('--fg-ps'); float.style.removeProperty('--fg-h'); float.style.removeProperty('--fg-ph'); return; }
    const w = float.clientWidth;
    const s = (w * 0.84) / DESIGN_W;          /* ノートPC はパネルの幅の 84%（右後方）。設計幅 1000px を縮小 */
    float.style.setProperty('--fg-s', String(s));
    float.style.setProperty('--fg-ps', String(Math.min(1, s * 1.1)));   /* スマホは PC 幅の構図と同じ比率で、左前方に重ねる */
    float.style.setProperty('--fg-h', pcfit.offsetHeight + 'px');
    float.style.setProperty('--fg-ph', phone.offsetHeight + 'px');
  };
  fit();
  window.addEventListener('resize', fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  window.addEventListener('load', fit);
})();
