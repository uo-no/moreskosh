/*
 * landing-fit.js — FishGate 入口ページ（/prep）の見本画面を、スマホ幅で枠ごと縮小して収める（キュー #733 追加指示）
 *
 * 見せ方だけの部品。PC の画面は横長の比率を保ったまま（設計幅 1000px）全体を縮小し、スマホの画面は丸い枠のまま縮小して重ねる。
 * 計算した倍率と高さを CSS 変数（--fg-s・--fg-ps・--fg-h・--fg-ph）として .fg-float に置くだけ。JS が無い・reduce でも動く（初期値で収まる）。
 * 広い幅（761px 以上）では何もしない（CSS 側で通常の配置）。
 */
(function () {
  'use strict';
  const float = document.querySelector('.fg-float');
  if (!float) return;
  const stage = float.querySelector('.fg-stage');
  const phone = float.querySelector('.fg-phone');
  if (!stage || !phone) return;
  const DESIGN_W = 1000, PHONE_W = 260;
  const fit = () => {
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    if (!mobile) { float.style.removeProperty('--fg-s'); float.style.removeProperty('--fg-ps'); float.style.removeProperty('--fg-h'); float.style.removeProperty('--fg-ph'); return; }
    const w = float.parentElement.clientWidth;
    const s = w / DESIGN_W;
    float.style.setProperty('--fg-s', String(s));
    float.style.setProperty('--fg-ps', String(Math.min(1, s * 1.6)));
    float.style.setProperty('--fg-h', stage.offsetHeight + 'px');
    float.style.setProperty('--fg-ph', phone.offsetHeight + 'px');
  };
  fit();
  window.addEventListener('resize', fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  window.addEventListener('load', fit);
})();
