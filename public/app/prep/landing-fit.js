/*
 * landing-fit.js — FishGate 入口ページ（/prep）の見本画面を、スマホ幅で枠ごと縮小して収める（キュー #733 追加指示）
 *
 * 見せ方だけの部品。PC の画面は横長の比率を保ったまま（設計幅 1000px）全体を縮小し、スマホの画面は丸い枠のまま縮小して重ねる。
 * 計算した倍率と高さを CSS 変数（--fg-s・--fg-ps・--fg-h・--fg-ph）として .fg-float に置くだけ。JS が無い・reduce でも動く（初期値で収まる）。
 * PC 幅ではスマホの倍率だけを設定する（#736 追加指示2：高さをノートPC全体の約 80% に保つ）。
 * #870：スマホ幅は CTA のすぐ下に、1画面に収まる構図を置く（スマホは画面が読める大きさ）。
 * #879：スマホ幅は、入る → 画面の中に止まる → 抜ける。止まる間はパネルを sticky で画面に貼り付ける（下に --fg-hold の長さを足す。開始は画面の幅いっぱいの大きさ。#877 の「枠の中でだけ止まる」形は置き換えた）。
 * #881：入る区間の振り付け。スマホは先に縮んでから左下へ滑り込み、ノートPC は右から滑り込んで、2台が同時に着地する。止まったあとは貼り付いたまま、スマホが左に小さく・ノートPC が大きい横並びまで引いてから次へ流れる。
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
  const DESIGN_W = 1000;
  /* #737：スクロール連動の演出。開始＝スマホ画面の寄り（大きく・中央）→ スクロールでスマホが縮小しながら左前方へ移り、ノートPC が現れ、
     最終形（#736 の両端末構図）に収まる。transform と opacity だけを動かし（レイアウトは毎フレーム組み直さない）、スクロールは奪わない。
     reduce・JS 無しでは何もせず、CSS の最終形を静止表示する */
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const panel = float.closest('.fg-panel');
  const floor = float.querySelector('.fg-floor');
  const canAnim = !reduce && !!panel;
  const track = panel && panel.parentElement; /* #879：貼り付くパネルが動ける範囲（スマホ幅だけ高さを足す） */
  const hero = float.closest('.fg-hero');
  /* 冒頭の overflow: hidden は sticky を止めてしまうので clip に替える。clip が無い古いブラウザでは静止した構図を出す */
  const canPin = !!(canAnim && hero && window.CSS && CSS.supports && CSS.supports('overflow', 'clip'));
  const BAR = 48; /* 上部の帯の高さ */
  let st = { s: 1, ps: 0.8 }, animOn = false, isMobile = false, m = null, ticking = false;
  /* #753：画面の高さは持っておき、スクロール中は読み直さない。スマホではアドレスバーの伸縮で innerHeight がスクロール中に変わり、
     その都度読むと同じスクロール位置でもスマホの位置・大きさが飛ぶ */
  let vw = window.innerWidth, vh = window.innerHeight;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const ease = (t) => t * t * (3 - 2 * t);
  /* #879：スマホ幅の区間（scrollY、px）。0→still＝入る（画面の幅いっぱいのスマホが縮んで左へ寄り、ノートPC が右から現れる。
     途中の pin0 でパネルが画面に貼り付き、残りの動きは画面の中で見える）、still→pin1＝止まる（パネルも端末も画面に対して動かない。ここで読む）、
     pin1→out＝引く（#881 追加修正：パネルは貼り付いたまま、スマホが左へ小さく、ノートPC が中央へ大きくなり、横並びになる）。
     そのあと st.rest のあいだ横並びのまま止まり、パネルが指のとおりに流れて次の文章へ。
     位置は貼り付いている間も動かない外側（track）から測る */
  const measureMobile = () => {
    const Hh = phone.offsetHeight, PW = phone.offsetWidth;
    const pin0 = Math.max(1, track.getBoundingClientRect().top + window.scrollY - st.stick);
    const still = pin0 + st.enter, pin1 = still + st.hold;
    /* 開始は中央の、画面の幅の 97% のスマホ（文字も一番大きい）。パネルより大きいので、上端をパネルの上端にそろえて下へはみ出させる（CTA との近さは変えない） */
    const S0 = Math.max(st.ps, Math.min(1.6, (vw * 0.97) / PW)), base = phone.offsetTop + Hh, W = float.clientWidth;
    const pW = panel.clientWidth, s2 = (0.863 * pW) / DESIGN_W, pcH2 = pcfit.offsetHeight * s2, k2 = Math.min(st.ps, (0.24 * vw) / PW);
    const pcTop2 = (panel.offsetHeight - pcH2 - 8) / 2 - float.offsetTop; /* 横並びはパネルの上下の中央 */
    return { mobile: true, still, pin1, out: pin1 + st.pull, S0, Hh, PW, base, left: phone.offsetLeft,
      /* 横並びの構図（本文は読めなくてよい）：スマホは画面の幅の 24% でパネルの左端から 5px、ノートPC は本体の右端をパネルの右端にそろえる。スマホの下端は 8px 手前（下） */
      s2, k2, cx2: 5 - float.offsetLeft + (PW * k2) / 2, bot2: pcTop2 + pcH2 + 8, pcX2: 0.95 * pW - float.offsetLeft - (pcfit.offsetLeft + pcfit.offsetWidth), pcY2: pcTop2 - pcfit.offsetTop,
      cx0: W / 2, cx1: phone.offsetLeft + (PW * st.ps) / 2, /* スマホの中心（横）：開始→最終 */
      top0: 12 - float.offsetTop, top1: base - Hh * st.ps, /* スマホの上端：開始→最終 */
      slide: 0.6 * W, pcH: pcfit.offsetHeight * st.s };
  };
  /* #881：入る区間の振り付け（p＝スクロール量そのままの進み具合 0→1）。縮みを先に進め、位置は後から追う。スマホの滑り込みと
     ノートPC の横移動は同じ緩急 land で、p=1 に同時に着地する（行き過ぎ・跳ね返りは無い）。
     縮み：出だしが一番速い。横：縮みより遅れて左へ。縦：さらに遅れるので、いったん持ち上がってから左下へ降りる小さな弧になる。
     ノートPC：不透明度は p=0.55 で上がり切り、残りは移動で見せる。下端は 12px 上から最終位置へ降ろす */
  const land = (t) => 1 - Math.pow(1 - t, 1.5);
  const renderMobile = () => {
    const y = window.scrollY;
    const p = clamp(y / m.still);                                /* 入る：0→1 */
    const t = clamp((y - m.pin1) / (m.out - m.pin1));            /* 引く：0→1。止まっている間は p=1・t=0 */
    const lx = land(Math.pow(p, 1.25)), ly = land(p * p);
    const r = 1 - land(clamp((p - 0.1) / 0.9)), pk = 1 - 0.12 * r; /* r＝ノートPC の移動の残り 1→0 */
    /* 入る（t=0）と引く（p=1）は重ならない。引く間も、スマホの縮みが先で、2台の移動は同じ緩急 land で同時に着地する */
    const l2 = land(t), k = m.k2 + (st.ps - m.k2) * Math.pow(1 - t, 2) + (m.S0 - st.ps) * Math.pow(1 - p, 2.5);
    const cx = m.cx0 + (m.cx1 - m.cx0) * lx + (m.cx2 - m.cx1) * l2;
    const top = m.top0 + (m.top1 - m.top0) * ly + (m.bot2 - m.Hh * m.k2 - m.top1) * l2;
    const tx = cx - (m.PW * k) / 2 - m.left, ty = top + m.Hh * k - m.base;
    phone.style.transform = `translate3d(${tx}px,${ty}px,0) scale(${k})`;
    pcfit.style.opacity = String(ease(clamp((p - 0.1) / 0.45)));
    pcfit.style.transform = `translate3d(${m.slide * r + m.pcX2 * l2}px,${m.pcH * (1 - pk) - 12 * r + m.pcY2 * l2}px,0) scale(${st.s * pk + (m.s2 - st.s) * l2})`;
    if (floor) { /* スマホの接地影。引く間はスマホの足元に付いていく */
      floor.style.opacity = String(ly);
      floor.style.transform = t > 0 ? `translate3d(${tx}px,${ty}px,0) scale(${k / st.ps})` : 'none';
    }
  };
  const measure = () => {
    m = null;
    if (!animOn) { /* 静止表示：連動で置いた値を消し、CSS の最終形に戻す */
      phone.style.transform = pcfit.style.transform = pcfit.style.opacity = '';
      if (floor) floor.style.opacity = floor.style.transform = '';
      return;
    }
    if (isMobile) { m = measureMobile(); return; }
    if (floor) floor.style.transform = '';
    const W = float.clientWidth, Hh = phone.offsetHeight, PW = phone.offsetWidth, pH = panel.offsetHeight;
    /* #756：開始は画面中央の大きなスマホ。上限は PC 幅で 1.5 倍（390px）、スマホ幅はパネル幅の 88% まで（高さはパネルに収める） */
    const S0 = Math.max(st.ps, Math.min(1.5, (panel.clientWidth * 0.88) / PW, (pH - 32) / Hh));
    const cy = pH / 2 - float.offsetTop;
    m = { S0, tx: W / 2 - (PW * S0) / 2 - phone.offsetLeft, ty: cy + (Hh * S0) / 2 - (phone.offsetTop + Hh), top: panel.getBoundingClientRect().top + window.scrollY, pH };
  };
  const render = () => {
    ticking = false;
    if (!m) return;
    if (m.mobile) { renderMobile(); return; }
    const c = m.top + m.pH / 2 - window.scrollY;
    /* #756：開いた直後（scrollY=0）は必ず開始状態。スマホ幅ではパネルが最初から画面の上寄りにあり、固定の 0.95vh を起点にすると
       読み込み時点で演出が進んで、スマホが小さく左へ寄る。終了（パネルが画面中央）は変えない */
    const from = Math.min(0.95 * vh, m.top + m.pH / 2);
    const p = ease(clamp((from - c) / Math.max(from - 0.5 * vh, 0.25 * vh)));
    const lp = ease(clamp((p - 0.2) / 0.6));
    phone.style.transform = `translate3d(${m.tx * (1 - p)}px,${m.ty * (1 - p)}px,0) scale(${st.ps + (m.S0 - st.ps) * (1 - p)})`;
    pcfit.style.opacity = String(lp);
    pcfit.style.transform = `translate3d(0,${36 * (1 - lp)}px,0) scale(${st.s * (0.94 + 0.06 * lp)})`;
    if (floor) floor.style.opacity = String(lp);
  };
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(render); } };
  const fit = () => {
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    const w = float.clientWidth;
    let s = 1, ps;
    isMobile = mobile;
    animOn = canAnim && !mobile;
    let stick = 0, enter = 0, hold = 0, pull = 0, rest = 0;
    if (mobile) {
      /* #870：ノートPC は幅の 89%（右上。設計幅 1000px を縮小）。スマホはその下半分に重ね、全体が上部の帯の下の1画面に収まる最大の大きさ */
      s = (w * 0.89) / DESIGN_W;
      float.style.setProperty('--fg-s', String(s));
      const pcH = pcfit.offsetHeight * s, Hh = phone.offsetHeight;
      let under = 0.5 * pcH;
      const room = vh - BAR - 80 - under; /* 80＝パネルの上下の余白＋スクロール位置のゆとり */
      ps = Math.max(0.55, Math.min(0.85, (w * 0.66) / phone.offsetWidth, room / Hh));
      if (canPin) {
        /* #879：止まって読む構図なので、日本語・英語の本文（元 13px）も実寸 11px に届く大きさ（0.86 倍）を目標にする。
           低い画面では、まずノートPC との重なりを深くし、それでも足りないときだけスマホを縮める。48＝パネルの余白 32＋上下 8 ずつ */
        const avail = vh - BAR - 48;
        const pinPs = Math.min(0.86, (w * 0.74) / phone.offsetWidth, (avail - 0.3 * pcH) / Hh);
        if (pinPs >= 0.55) { /* 1画面に入らないほど低い画面（横向きなど）では貼り付けず、静止した構図のまま */
          ps = pinPs;
          under = Math.min(0.5 * pcH, avail - ps * Hh);
          const pH = under + ps * Hh + 32;
          stick = BAR + (vh - BAR - pH) / 2; /* 上部の帯の下の中央に貼り付ける */
          enter = 0.3 * vh; /* 貼り付いてから構図が決まるまで。縮んでいくところを画面の中で見せる */
          hold = 0.8 * vh; /* 止まる長さ。1回のスワイプでは通り過ぎない長さ */
          pull = 0.5 * vh; /* #881 追加修正：止まったあと、横並びまで引く長さ */
          rest = 0.15 * vh; /* 横並びになってから流れ始めるまで。着地を見せる */
          animOn = true;
        }
      }
      float.style.setProperty('--fg-h', (under + ps * Hh) + 'px');
    } else {
      float.style.removeProperty('--fg-s'); float.style.removeProperty('--fg-h');
      /* スマホの高さ＝ノートPC全体（本体を含む）の高さの約 80%（#736 追加指示2） */
      ps = Math.min(1, (0.8 * pcfit.offsetHeight) / phone.offsetHeight);
    }
    float.style.setProperty('--fg-ps', String(ps));
    float.style.setProperty('--fg-ph', phone.offsetHeight + 'px');
    if (panel) panel.classList.toggle('fg-anim', animOn);
    if (hero) {
      hero.classList.toggle('fg-pin', hold > 0);
      hero.style.setProperty('--fg-stick', stick + 'px'); hero.style.setProperty('--fg-hold', enter + hold + pull + rest + 'px');
    }
    st = { s, ps, stick, enter, hold, pull, rest };
    measure(); render();
  };
  fit();
  /* #753：タッチ端末の「高さだけの小さな変化」（アドレスバーの伸縮）では何もしない。向きの変更・窓の大きさの変更では測り直す */
  const coarse = window.matchMedia('(pointer: coarse)');
  window.addEventListener('resize', () => {
    if (coarse.matches && window.innerWidth === vw && Math.abs(window.innerHeight - vh) < 160) return;
    vw = window.innerWidth; vh = window.innerHeight;
    fit();
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  window.addEventListener('load', fit);
  if (canAnim) window.addEventListener('scroll', onScroll, { passive: true });
})();
