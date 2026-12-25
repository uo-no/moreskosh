/*
 * pastel-figure.js — PasteL の「集まったもの」に出す、著者の姿と棚の絵（キュー #851）。window.PastelFigure を公開する。SVG の文字列を返すだけで、DOM と通信は持たない。
 *
 * 段階（1〜5）は pastel-collection.js の progress が決める。ここは形にするだけで、数字も言葉も出さない。
 *   1 小さく淡い影 → 2 色が付き、巻物を持つ → 3 衣のひだと、土地の線 → 4 色と背景が満ちる → 5 縁取りのある完成した姿
 * 肖像ではない。顔は描かず、人はみな同じ形にする。書いた人の分からない文書は、人でなく巻物で表す。
 * 背景は、紹介の「土地」に書いてある地名から選ぶ。不明・「〜とする説」の土地は描かない。
 * 色は親の color（レーンの差し色）と中立色だけ。
 */
(function (root) {
  'use strict';
  const SCENES = [[/アレクサンドリア|スミルナ/, 'sea'], [/リヨン|アンティオキア/, 'river'], [/ローマ/, 'hills']];
  function scene(land) {
    if (!land || /不明|説/.test(land)) return '';
    const s = SCENES.find(([re]) => re.test(land));
    return s ? s[1] : '';
  }
  const isDocument = (key) => /\((anonymous|attributed)\)$/.test(key);

  const BG = 'var(--bg)', C = 'currentColor';
  const line = (d, w, o) => `<path d="${d}" fill="none" stroke="${C}" stroke-width="${w}" stroke-linecap="round" opacity="${o}"/>`;
  const area = (d, o) => `<path d="${d}" fill="${C}" opacity="${o}"/>`;

  /* 土地：3は線だけ、4からは面で満ちる */
  const LAND = {
    hills: { line: 'M8 82Q24 56 42 76Q62 48 88 78', area: 'M8 82Q24 56 42 76Q62 48 88 78V106H8Z', more: 'M8 94Q30 80 52 92T88 90' },
    sea: { line: 'M8 74H88', area: 'M8 74H88V106H8Z', more: 'M10 83q5-4 10 0t10 0M66 83q5-4 10 0t10 0M10 93q5-4 10 0M76 93q5-4 10 0' },
    river: { line: 'M8 72Q28 54 46 70Q66 56 88 72', area: 'M8 72Q28 54 46 70Q66 56 88 72V106H8Z', more: 'M74 67Q66 78 75 87T72 106M81 68Q75 78 83 87T82 106' },
  };
  function backdrop(kind, stage) {
    const l = LAND[kind];
    return (stage >= 4 ? area('M8 106V46a40 40 0 0 1 80 0V106Z', 0.12) : '')
      + (l && stage >= 4 ? area(l.area, 0.22) : '')
      + (l && stage >= 3 ? line(l.line, 1.5, 0.6) + line(l.more, 1.2, 0.5) : '')
      + (stage >= 5 ? line('M6 107V46a42 42 0 0 1 84 0V107', 3, 1) + line('M2 108H94', 4, 1) : '');
  }

  const DEPTH = [0, 0.25, 0.55, 0.7, 0.88, 1], SIZE = [0, 0.6, 0.72, 0.82, 0.92, 0.96];
  const paper = (x, y, w, h, r) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${BG}" stroke="${C}" stroke-width="1.5"/>`;
  function person(stage) {
    const robe = 'M48 51C34 51 27 61 25 76L20 106H76L71 76C69 61 62 51 48 51Z';
    return `<path d="${robe}" fill="${BG}"/><circle cx="48" cy="37" r="12" fill="${BG}"/>`
      + area(robe, DEPTH[stage]) + `<circle cx="48" cy="37" r="12" fill="${C}" opacity="${DEPTH[stage] * 0.55}"/>`
      + (stage >= 3 ? `<g fill="none" stroke="${BG}" stroke-width="1.8" stroke-linecap="round"><path d="M37 54Q50 72 70 74"/><path d="M33 58Q46 80 72 83"/><path d="M34 84L31 105M44 88L43 105M56 91L58 105"/><path d="M22 100H75"/></g>` : '')
      + (stage === 5 ? paper(33, 70, 30, 20, 2) + line('M38 76H58M38 80H58M38 84H52', 1.4, 0.8)
        : stage >= 2 ? `<g transform="rotate(-24 50 80)">${paper(35, 73, 30, 13, 1)}${line('M39 77H61M39 81.5H55', 1.3, 0.8)}<path d="M33.5 70V89M66.5 70V89" stroke="${BG}" stroke-width="7" stroke-linecap="round"/>${line('M33.5 70V89M66.5 70V89', 4, 1)}</g>` : '');
  }
  function scroll(stage) {
    const rod = (y) => `<rect x="21" y="${y}" width="54" height="9" rx="4.5" fill="${BG}"/><rect x="21" y="${y}" width="54" height="9" rx="4.5" fill="${C}" opacity="${DEPTH[stage]}"/>`;
    return `<rect x="27" y="44" width="42" height="56" fill="${BG}" stroke="${C}" stroke-width="1.5" stroke-opacity="${DEPTH[stage]}"/>` + rod(38) + rod(97)
      + (stage >= 2 ? line('M34 56H62M34 63H62M34 70H54', 1.8, DEPTH[stage]) : '')
      + (stage >= 3 ? line('M34 77H62M34 84H62M34 91H50', 1.8, DEPTH[stage]) + line('M17 42.5H20M76 42.5H79M17 101.5H20M76 101.5H79', 4, DEPTH[stage]) : '');
  }
  function figure(key, land, stage) {
    const k = SIZE[stage], place = `translate(${(48 * (1 - k)).toFixed(2)} ${(106 * (1 - k)).toFixed(2)}) scale(${k})`;
    return `<svg class="pl-figure" viewBox="0 0 96 112" aria-hidden="true" focusable="false">${backdrop(scene(land), stage)}<g transform="${place}">${isDocument(key) ? scroll(stage) : person(stage)}</g></svg>`;
  }

  /* 棚：巻の列が、集めた割合（ratio 0〜1）に比例して左から埋まる */
  const N = 24, W = 8, STEP = 9.5, X0 = 7, HEIGHTS = [20, 23, 18, 22, 24, 19, 21];
  function shelf(ratio, stage) {
    let ghost = '', full = '', band = '';
    for (let i = 0; i < N; i++) {
      const h = HEIGHTS[i % HEIGHTS.length], x = X0 + i * STEP, w = Math.max(0, Math.min(1, ratio * N - i)) * W;
      ghost += `<rect x="${x}" y="${31 - h}" width="${W}" height="${h}"/>`;
      if (w) full += `<rect data-fill x="${x}" y="${31 - h}" width="${+w.toFixed(3)}" height="${h}"/>`;
      if (w === W) band += `M${x} ${36 - h}h${W}M${x} 27h${W}`;
    }
    return `<svg class="pl-shelf" viewBox="0 0 240 36" aria-hidden="true" focusable="false"><g fill="var(--g-line)">${ghost}</g><g fill="${C}" opacity="${[0, 0.45, 0.6, 0.75, 0.9, 1][stage]}">${full}</g>`
      + (stage >= 3 && band ? `<path d="${band}" stroke="${BG}" stroke-width="1.3"/>` : '')
      + line('M2 32.5H238', stage >= 2 ? 3 : 1, stage >= 2 ? 1 : 0.5)
      + (stage >= 4 ? line('M2.5 4V32M237.5 4V32', 3, 1) : '')
      + (stage >= 5 ? line('M2 3H238', 4, 1) : '') + '</svg>';
  }

  /* ═════════ キャラ（キュー #852） ═════════
     全員が同じ骨格・同じ目と口。著者ごとに決めるのは CAST の1行（肌・髪・差し色・衣・持ち物・土地）だけで、出し分けは LAYERS の共通の規則がする。
     画布は 100×100、足元は y=85（下から15%）、高さは 頭：胴：脚＝6：3：1（頭 y13–56.2、胴 –77.8、脚 –85）、頭の幅は52、首は無い。線・グラデーションは使わず、色面だけで描く。
     色は css/tokens.css の --pastel-fig-* だけ。段階1は encounter の単色の影で、顔・目・マントだけを淡い面で示し、全体を opacity で薄くする。
     いまはユスティノスだけ（第1段の見本。棚にはまだ出さない）。本人の確認の後、残りの著者を CAST に足して、上の姿と置き換える。 */
  const LAYERS = [   /* 奥から順。from＝出し始める段階 */
    { name: 'ground', from: 4 }, { name: 'land', from: 4 }, { name: 'books', from: 4 },
    { name: 'shadow', from: 1 }, { name: 'base', from: 1 }, { name: 'costume', from: 1 }, { name: 'detail', from: 3 },
    { name: 'face', from: 1 }, { name: 'item', from: 2 },
  ];
  const ACCENT = [0, 1, 0.65, 0.78, 0.9, 1];   /* 差し色の濃さ。100% で一番はっきりする */
  const SMALL = 0.74;                          /* 段階1の大きさ。2からは全員同じ大きさで、頭の高さが揃う */

  /* p(形, 色の名前, 濃さ, 段階1での描き方)。段階1での描き方：省けば encounter の影、[色, 濃さ] ならその淡い面、null なら描かない */
  const COSTUME = {
    /* 哲学者のマント：片方の肩から斜めに掛ける */
    mantle: {
      costume: (p, a) => { const d = 'M59 50C64.5 53 66.4 58 67 62L69.5 73Q70.3 77 66 77.6Q57 78.8 47.5 78.3C43 72 38 67.4 31.8 67L33 62Q34 57.5 37 55Q48 62 59 50Z'; return p(d, 'paper', 1, null) + p(d, a.accent, a.depth, ['bg-circle', 0.4]); },
      detail: (p, a) => p('M37 55Q48 62 59 50L63 53.4Q50 68 33.8 59.6Q35 56.6 37 55Z', 'paper') + p('M47.5 78.3Q57 78.8 66 77.6Q70.3 77 69.5 73L69.3 72.2Q57 75.6 45 74.8Z', 'paper'),
    },
  };
  const HAIR = {
    /* 短い髪と、丸い髭 */
    bearded: {
      back: (p, h) => p('M50 13C66 13 76 22 76 35C76 48 65 56.2 50 56.2S24 48 24 35C24 22 34 13 50 13Z', h),
      front: (p, h) => p('M50 13C66 13 76 22 76 35C76 48 65 56.2 50 56.2S24 48 24 35C24 22 34 13 50 13ZM50 22.6C39 20.6 29 24.6 27 33.4C26 42 31.4 48.6 38.4 48.4Q44 46.6 50 46.6T61.6 48.4C68.6 48.6 74 42 73 33.4C71 24.6 61 20.6 50 22.6Z', h),
    },
  };
  const ITEM = {
    /* 巻物：閉じたものを持ち、完成した姿でほどける */
    scroll: (p, stage, a) => {
      const edge = (y, h) => p(`M71 ${y}h15v${h}h-15Z`, 'hair-3');   /* 白い面の上でも紙の形が見えるように、一回り大きい面を敷く */
      const sheet = (y, h) => edge(y, h) + p(`M72 ${y}h13v${h}h-13Z`, 'paper');
      const rod = (y) => p(`M70 ${y}h17a2.4 2.4 0 0 1 0 4.8h-17a2.4 2.4 0 0 1 0-4.8Z`, 'wood');
      const text = (y, w) => p(`M74.5 ${y}h${w}v2h-${w}Z`, 'hair-3');
      return stage === 5
        ? sheet(53, 26) + text(57.6, 8) + text(70, 8) + text(74, 5) + rod(50) + rod(78)
        : sheet(54, 19) + p('M71 61.5h15v5h-15Z', 'paper') + p('M71 61.5h15v5h-15Z', a.accent, a.depth) + rod(51) + rod(71.6);
    },
  };
  const LANDSCAPE = {
    hills: (p) => p('M10.8 70Q22 45 36 62Q52 38 70 58Q80 50 89.2 70A44 44 0 0 1 10.8 70Z', 'blue-light', 1) + p('M8.7 65.2Q28 60 50 68T91.3 65.2A44 44 0 0 1 8.7 65.2Z', 'blue-base', 0.35),
  };
  const CAST = {   /* 鍵は索引の author_ja */
    'ユスティノス': { skin: 'skin-2', hair: 'hair-1', beard: 'bearded', accent: 'accent-terracotta', costume: 'mantle', item: 'scroll', land: 'hills' },
  };

  function character(name, stage) {
    const c = CAST[name];
    if (!c || !(stage >= 1 && stage <= 5)) return '';
    const p = (d, color, o = 1, first) => {
      if (stage === 1 && first === null) return '';
      const [fill, op] = stage === 1 ? first || ['encounter', 1] : [color, o];
      return `<path fill-rule="evenodd" d="${d}" fill="var(--pastel-fig-${fill})"${op === 1 ? '' : ` opacity="${op}"`}/>`;
    };
    const oval = (x, y, rx, ry) => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
    const H = HAIR[c.beard], K = COSTUME[c.costume], a = { accent: c.accent, depth: ACCENT[stage] };
    const draw = {
      ground: () => p(oval(50, 50, 44, 44), 'bg-circle', 1),
      land: () => LANDSCAPE[c.land](p),
      /* 棚の本：80% で並び始め、100% で増える */
      books: () => [['blue-deep', 15], ['paper', 12], ['blue-base', 16], ['hair-4', 13], ['blue-deep', 14]].slice(0, stage === 5 ? 5 : 3)
        .map(([color, h], i) => p(`M${+(14 + i * 3.4).toFixed(1)} ${72 - h}h3v${h}h-3Z`, color, 1)).join('') + p('M13.4 72h19v2.2h-19Z', 'wood', 1),
      shadow: () => p(oval(50, 86, 21, 3), 'shadow', 1, ['shadow', 0.8]),
      base: () => p('M39 75h8.8v7a3 3 0 0 1-3 3h-6.6a2.9 2.9 0 0 1 .8-5.7ZM52.2 75h8.8v4.3a2.9 2.9 0 0 1 .8 5.7h-6.6a3 3 0 0 1-3-3Z', c.skin)
        + p('M50 48C60 48 65.5 55 67 62L69.5 73Q70.3 77 66 77.6Q50 79.4 34 77.6Q29.7 77 30.5 73L33 62C34.5 55 40 48 50 48Z', 'blue-base')
        + H.back(p, c.hair),
      costume: () => K.costume(p, a),
      detail: () => K.detail(p, a),
      /* 目は頭の幅の20%の白目、その半分の黒目、光の点1つ。口は小さな弧、頬は薄く */
      face: () => p('M50 15C65 15 74 23 74 35C74 47 64 54 50 54S26 47 26 35C26 23 35 15 50 15Z', c.skin, 1, ['bg-circle', 0.7]) + H.front(p, c.hair)
        + p(oval(33, 42.6, 3.4, 2.4), 'cheek', 0.8, null) + p(oval(67, 42.6, 3.4, 2.4), 'cheek', 0.8, null)
        + [40.4, 59.6].map((x) => p(oval(x, 34, 5.2, 5.2), 'eye-white', 1, ['eye-white', 0.7]) + p(oval(x, 34.2, 2.7, 2.7), 'ink', 1, ['ink', 0.35]) + p(oval(x - 0.9, 33.2, 0.95, 0.95), 'eye-white', 1, null)).join('')
        + p('M46.8 41Q50 45.4 53.2 41Q50 42.9 46.8 41Z', 'ink', 1, ['ink', 0.35]),
      /* 持ち物と、それを持つ手。手は丸いミトン形で、反対の手はマントの前に添える */
      item: () => p('M61 55.5Q71 56 75 61.5L70 67.6Q65 63.4 60 63.4Z', 'blue-base') + ITEM[c.item](p, stage, a) + p(oval(73, 64.6, 4.6, 4.3), c.skin) + p(oval(35, 69, 4.6, 4.3), c.skin),
    };
    const g = LAYERS.filter((l) => stage >= l.from).map((l) => `<g class="pf-${l.name}">${draw[l.name]()}</g>`).join('');
    const size = stage === 1 ? ` transform="translate(${50 * (1 - SMALL)} ${85 * (1 - SMALL)}) scale(${SMALL})" opacity="0.75"` : '';
    return `<svg class="pl-char" viewBox="0 0 100 100" role="img" aria-label="${name}" data-stage="${stage}"><g${size}>${g}</g></svg>`;
  }

  const api = { scene, isDocument, figure, shelf, character, cast: Object.keys(CAST), LAYERS };
  root.PastelFigure = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
