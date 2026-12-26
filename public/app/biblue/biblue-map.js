/*
 * biblue-map.js — BiBlue（/biblue、キュー #866）の土地マップの形。window.BiblueMap を公開する。位置の計算と SVG の文字列だけで、DOM・通信・保存は持たない。
 *
 * 地図は幅 360 の1枚。上から下へ、大区分ごとの島が並び、島の中に土地が積まれ、1本の道が左右に曲がりながら全部をつなぐ。諸書だけは、本道の脇の小さな島。
 *   layout(Road)        → { w, h, islands, lands, stops, roads }。丸（stops）と道（roads）は1対1で、roads[i] は stops[i] に着くまでの道
 *   svg(L, o)           → 地面・道・景色の絵。押せる丸・名前・ロバ・証人は biblue-page.js が上に置く
 * 色は css/tokens.css にある色の名前（LOOK の color）だけ。薄い色と濃い色は css/biblue.css が作る。
 * 景色の絵（ART）は、biblue-road.js の scene（口語訳のその範囲に出てくる語）のどれかを影絵にしたもの。文字や説明は付けない。
 */
(function (root) {
  'use strict';
  const W = 360, SEA = 60, HEAD = 34, LAND = 108, SIDE = 92, STEP = 98, TITLE = 80;
  const LEFT = 104, RIGHT = 256, SHORE = [6, 354], SIDE_SHORE = [132, 354], SIDE_X = 184, SIDE_ROAD = 48;

  /* 土地ごとの色と、景色の絵。隣どうしは違う色にする */
  const LOOK = {
    world: ['sage'], fathers: ['ochre', 'tent'], exodus: ['terracotta', 'mount'], judges: ['teal', 'horn'], united: ['lavender', 'temple'], divided: ['taupe', 'altar'], north: ['slate', 'dial'], captive: ['rose', 'fire'], return: ['ochre', 'wall'],
    isaiah: ['sage', 'vine'], jeremiah: ['taupe', 'pot'], daniel: ['terracotta', 'flame'], twelve: ['teal', 'fish'],
    job: ['slate', 'star'], psalms: ['sage', 'harp'], proverbs: ['ochre', 'gate'], songs: ['rose', 'lily'],
    jesus: ['teal', 'boat'], acts: ['terracotta', 'fire'],
    paul: ['lavender', 'jar'], general: ['ochre', 'lamp'], revelation: ['slate', 'city'],
  };
  /* ステップの脇の景色（創世記1–11）：光・園・箱舟・塔 */
  const SIGHT = { 'gen-1-1': 'light', 'gen-1-24': 'tree', 'gen-2-1': 'tree', 'gen-3-8': 'tree', 'gen-6-13': 'ark', 'gen-11-1': 'tower' };

  /* 影絵。40×40、地面は y=40 */
  const dot = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  const FIRE = 'M20 6Q32 18 31 29Q30 40 20 40Q10 40 9 29Q9 22 14 17Q15 22 18 22Q21 15 20 6Z';
  const ART = {
    light: dot(20, 20, 9) + [0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = i * Math.PI / 4, p = (r, d) => `${(20 + r * Math.cos(a + d)).toFixed(1)} ${(20 + r * Math.sin(a + d)).toFixed(1)}`; return `M${p(12, -0.16)}L${p(19, 0)}L${p(12, 0.16)}Z`; }).join(''),
    tree: dot(20, 14, 12) + dot(11, 20, 8) + dot(29, 20, 8) + 'M17.5 24H22.5V40H17.5Z',
    ark: 'M2 27H38L32 40H8ZM9 17H31V25H9ZM6 17L20 9L34 17Z',
    tower: 'M8 40L10 30H30L32 40ZM11 28.5L12.6 20H27.4L29 28.5ZM13.6 18.5L15 11H25L26.4 18.5ZM16.4 9.5L17.4 3H22.6L23.6 9.5Z',
    tent: 'M20 10L39 40H24L20 28L16 40H1Z', mount: 'M0 40L15 9L23 24L28 16L40 40Z', horn: 'M4 27Q22 29 31 12L38 21Q27 38 4 32Z',
    temple: 'M3 15L20 5L37 15ZM5 17H35V20H5ZM7 22H11V35H7ZM15 22H19V35H15ZM22 22H26V35H22ZM30 22H34V35H30ZM3 37H37V40H3Z',
    altar: 'M8 24H32V40H8ZM5 19H35V22H5ZM20 4Q26 11 24 17H16Q14 11 20 4Z', dial: 'M6 36H34V40H6ZM10 34L10 12L30 34Z',
    fire: FIRE, flame: FIRE, wall: 'M2 18H8V22H13V18H19V22H24V18H30V22H34V18H38V40H25V33A5 5 0 0 0 15 33V40H2Z',
    vine: 'M18 4H21V10H18Z' + [[13, 14], [20, 14], [27, 14], [16.5, 21], [23.5, 21], [20, 28]].map(([x, y]) => dot(x, y, 4)).join(''),
    pot: 'M14 8H26V12Q35 18 33 28Q31 40 20 40Q9 40 7 28Q5 18 14 12Z', jar: 'M15 6H25V11Q33 16 32 27L28 40H12L8 27Q7 16 15 11Z',
    fish: 'M4 24Q15 10 29 22L38 14V34L29 26Q15 38 4 24Z', star: 'M20 4L24.4 15L36 15.6L27 23L30 34L20 27.6L10 34L13 23L4 15.6L15.6 15Z',
    harp: 'M8 38Q4 12 14 6Q20 14 34 12L33 17Q20 18 15 14Q10 22 13 34L30 18L33 21L14 40Z', gate: 'M5 40V14Q20 0 35 14V40H28V20Q20 12 12 20V40Z',
    lily: 'M18.6 20H21.4V40H18.6ZM20 22Q8 20 7 6Q14 8 17 13L20 4L23 13Q26 8 33 6Q32 20 20 22Z',
    boat: 'M4 29H36L30 39H10ZM19 4H21V27H19ZM17 7V26H6Q15 18 17 7ZM23 10Q31 18 32 26H23Z', lamp: 'M4 24Q12 20 20 24H34Q32 36 22 37V40H12V37Q5 34 4 24ZM33 8Q39 15 34 21Q28 17 33 8Z',
    city: 'M2 24H9V14H15V24H17V8L20 4L23 8V24H25V14H31V24H38V40H2Z',
  };

  const bend = (a, b) => { const m = (a.y + b.y) / 2; return `C${a.x} ${m} ${b.x} ${m} ${b.x} ${b.y}`; };
  function layout(Road) {
    const L = { w: W, islands: [], lands: [], stops: [], roads: [] };
    let y = 24, right = false, last = null, side = null;
    for (const r of Road.REGIONS) {
      const [x0, x1] = r.side ? SIDE_SHORE : SHORE, top = y, isle = { id: r.id, x0, x1, y0: top, side: !!r.side };
      y += HEAD;
      if (r.side) side = { from: last, top };
      let before = r.side ? { x: SIDE_ROAD, y: top + 6 } : last;
      for (const bk of r.lands) {
        const first = y === top + HEAD, h = bk.steps.length ? TITLE + bk.steps.length * STEP + 8 : r.side ? SIDE : LAND, land = { id: bk.id, region: r.id, x0, x1, y0: first ? top : y, y1: y + h, title: y + 28 };
        L.lands.push(land);
        (bk.steps.length ? bk.steps : [null]).forEach((s, i) => {
          const at = { land: bk.id, step: s ? s.id : null, x: r.side ? SIDE_X : right ? RIGHT : LEFT, y: s ? y + TITLE + STEP / 2 + i * STEP : y + h / 2, right: !r.side && right, side: !!r.side };
          if (!r.side) right = !right;
          let d;
          if (!before) d = `M${at.x} ${at.y - 62}V${at.y}`;
          else if (side && !r.side) {   /* 脇の島の横を、海沿いに通り過ぎる */
            const a = { x: SIDE_ROAD, y: side.top + 6 }, b = { x: SIDE_ROAD, y: isle.y0 - SEA - 20 };
            d = `M${side.from.x} ${side.from.y}${bend(side.from, a)}V${b.y}${bend(b, at)}`;
            side = null;
          } else d = `M${before.x} ${before.y}${bend(before, at)}`;
          L.roads.push({ d, side: !!r.side });
          L.stops.push(at);
          before = at;
          if (!r.side) last = at;
        });
        y += h;
      }
      isle.y1 = y;
      L.islands.push(isle);
      y += SEA;
    }
    L.h = y - SEA + 24;
    return L;
  }

  /* 土地の境目の波。隣の土地と重ねて、すき間を作らない */
  const wavy = (l, first) => { const w = l.x1 - l.x0, y = l.y0; return first ? `M${l.x0} ${y}H${l.x1}V${l.y1 + 8}H${l.x0}Z` : `M${l.x0} ${y}q${w / 8} -9 ${w / 4} 0t${w / 4} 0t${w / 4} 0t${w / 4} 0V${l.y1 + 8}H${l.x0}Z`; };
  const art = (name, x, y, s, cls) => `<path class="bb-art ${cls}" data-art="${name}" d="${ART[name]}" transform="translate(${x - 20 * s} ${y - 40 * s}) scale(${s})"/>`;
  /* 通った道の脇の花。道と名前に重ならない、決まった場所へ */
  const flowers = (s) => [[-44, 26], [112, 25], [-30, -36]].map(([a, y], i) => [s.right ? -a : a, y, i]).map(([x, y, i]) => `<path class="bb-flower" data-c="${i % 3}" d="${[0, 1, 2, 3, 4].map((k) => dot(+(s.x + x + 3.4 * Math.cos(k * 1.257)).toFixed(1), +(s.y + y + 3.4 * Math.sin(k * 1.257)).toFixed(1), 2.4)).join('')}"/>`).join('');

  /* 丸の脇の景色。現在地では、そこにロバが立つので描かない。中身の無い土地では、名前の向こう側に置く */
  function sight(s, land, o) {
    if (!s.step) return art(LOOK[land][1], s.side ? 336 : s.right ? 40 : 320, s.y + (s.side ? 38 : 46), s.side ? 0.7 : 1.05, '');
    return !SIGHT[s.step] || s === o.here ? '' : art(SIGHT[s.step], s.right ? 320 : 40, s.y + 22, 1.15, o.passed(s) ? 'is-done' : '');
  }

  /* o：{ passed(stop) 終えたか, done(landId) 土地を全部通ったか, here 現在地の丸, fresh いま終えたステップの id（色が付く動きを1回だけ見せる） } */
  function svg(L, o) {
    const color = (id) => `--land:var(--pastel-fig-accent-${LOOK[id][0]})`, clip = (i) => `bb-isle-${i.id}`;
    const isles = L.islands.map((i) => {
      const lands = L.lands.filter((l) => l.region === i.id);
      return `<path class="bb-shore" d="M${i.x0 + 30} ${i.y0 + 6}H${i.x1 - 30}a30 30 0 0 1 30 30V${i.y1 - 22}a30 30 0 0 1 -30 30H${i.x0 + 30}a30 30 0 0 1 -30 -30V${i.y0 + 36}a30 30 0 0 1 30 -30Z"/>
        <clipPath id="${clip(i)}"><rect x="${i.x0}" y="${i.y0}" width="${i.x1 - i.x0}" height="${i.y1 - i.y0}" rx="30"/></clipPath>
        <g clip-path="url(#${clip(i)})">${lands.map((l, n) => {
          const stops = L.stops.filter((s) => s.land === l.id), id = `bb-soil-${l.id}`, walked = stops.filter((s) => s.step && o.passed(s));
          return `<g class="bb-soil${o.done(l.id) ? ' is-done' : ''}" data-soil="${l.id}" style="${color(l.id)}"><path class="bb-ground" d="${wavy(l, !n)}"/>`
            + (walked.length ? `<clipPath id="${id}"><path d="${wavy(l, !n)}"/></clipPath><g clip-path="url(#${id})">${walked.map((s) => `<path class="bb-bloom${s.step === o.fresh ? ' is-fresh' : ''}" pathLength="1" d="${L.roads[L.stops.indexOf(s)].d}"/>`).join('')}</g>${walked.map(flowers).join('')}` : '')
            + stops.map((s) => sight(s, l.id, o)).join('')
            + '</g>';
        }).join('')}</g>`;
    }).join('');
    const roads = L.stops.map((s, i) => ({ s, d: L.roads[i].d, ok: s.step && o.passed(s) }));
    const line = (cls, list) => list.map((r) => `<path class="${cls}${r.s.step && r.s.step === o.fresh ? ' is-fresh' : ''}"${/walked/.test(cls) ? ' pathLength="1"' : ''} d="${r.d}"/>`).join('');
    return `<svg class="bb-land" viewBox="0 0 ${L.w} ${L.h}" aria-hidden="true" focusable="false">${isles}
      ${line('bb-road-edge', roads.filter((r) => r.s.step))}${line('bb-road', roads.filter((r) => r.s.step))}${line('bb-road-yet', roads.filter((r) => !r.s.step))}${line('bb-road-walked', roads.filter((r) => r.ok))}</svg>`;
  }

  const api = { layout, svg, LOOK, SIGHT, ART };
  root.BiblueMap = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
