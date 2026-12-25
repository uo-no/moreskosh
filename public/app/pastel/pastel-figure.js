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
     画布は 100×100、足元は y=85（下から15%）、頭：胴：脚＝28：28：14。線・グラデーションは使わず、色面だけで描く。
     色は css/tokens.css の --pastel-fig-* だけ。段階1は encounter の単色の影で、顔とマントだけを淡い面で示し、全体を opacity で薄くする。
     いまはユスティノスだけ（第1段の見本。棚にはまだ出さない）。本人の確認の後、残りの著者を CAST に足して、上の姿と置き換える。 */
  const LAYERS = [   /* 奥から順。from＝出し始める段階 */
    { name: 'ground', from: 4 }, { name: 'land', from: 4 }, { name: 'books', from: 4 },
    { name: 'shadow', from: 1 }, { name: 'base', from: 1 }, { name: 'costume', from: 1 }, { name: 'detail', from: 3 },
    { name: 'face', from: 1 }, { name: 'item', from: 2 },
  ];
  const ACCENT = [0, 1, 0.55, 0.7, 0.85, 1];   /* 差し色の濃さ。100% で一番はっきりする */
  const SMALL = 0.74;                          /* 段階1の大きさ。2からは全員同じ大きさで、頭の高さが揃う */

  /* p(形, 色の名前, 濃さ, 段階1での描き方)。段階1での描き方：省けば encounter の影、[色, 濃さ] ならその淡い面、null なら描かない */
  const COSTUME = {
    /* 哲学者のマント：片方の肩から斜めに掛ける */
    mantle: {
      costume: (p, a) => { const d = 'M57 43C64 44 68 50 69 58L71.4 72.6Q71.8 75.4 69 76Q58 78.4 47 77C42 70 36 63 31 60Q33 52 38 48Q49 51 57 43Z'; return p(d, 'paper', 1, null) + p(d, a.accent, a.depth, ['bg-circle', 0.4]); },
      detail: (p, a) => p('M57 43Q49 51 38 48L35.6 50.6Q50 55 60.5 44.2Z', 'paper', 0.9) + p('M47 77Q58 78.4 69 76Q71.8 75.4 71.4 72.6L71 71.4Q59 75 44.4 73.4Z', 'paper', 0.9),
    },
  };
  const HAIR = {
    /* 短い髪と、丸い髭 */
    bearded: {
      back: (p, h) => p('M50 14.5C60.5 14.5 67 21 67 30Q67 35 63.5 37H36.5Q33 35 33 30C33 21 39.5 14.5 50 14.5Z', h),
      front: (p, h) => p('M50 14.5C60.5 14.5 67 21 67 30C67 40 60 46.5 50 46.5S33 40 33 30C33 21 39.5 14.5 50 14.5ZM50 21.5Q41 20.5 36 27.5V33Q38.5 38.4 45 37Q50 36 55 37Q61.5 38.4 64 33V27.5Q59 20.5 50 21.5Z', h),
    },
  };
  const ITEM = {
    /* 巻物：閉じたものを持ち、完成した姿でほどける */
    scroll: (p, stage) => {
      const edge = (y, h) => p(`M69 ${y}h14v${h}h-14Z`, 'hair-3', 1);   /* 白い面の上でも紙の形が見えるように、一回り大きい面を敷く */
      const rod = (y) => p(`M67 ${y}h18a2 2 0 0 1 0 4.4h-18a2 2 0 0 1 0-4.4Z`, 'wood', 1);
      const text = (y, w) => p(`M71 ${y}h${w}v1.8h-${w}Z`, 'hair-3', 1);
      return stage === 5
        ? edge(47, 29) + p('M70 47h12v29h-12Z', 'paper', 1) + text(53, 10) + text(62.6, 10) + text(66.4, 7) + text(70.2, 10) + rod(45) + rod(74)
        : edge(44, 24) + p('M70 44h12v24h-12Z', 'paper', 1) + p('M69 53h14v6h-14Z', 'hair-3', 1) + rod(41) + rod(66.6);
    },
  };
  const LANDSCAPE = {
    hills: (p) => p('M10.8 70Q22 45 36 62Q52 38 70 58Q80 50 89.2 70A44 44 0 0 1 10.8 70Z', 'blue-light', 1) + p('M8.7 65.2Q28 60 50 68T91.3 65.2A44 44 0 0 1 8.7 65.2Z', 'blue-base', 0.6),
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
      shadow: () => p(oval(50, 86, 20, 3), 'shadow', 1, ['shadow', 0.8]),
      base: () => p('M40 68h8.4v14.5a2.5 2.5 0 0 1-2.5 2.5h-6.4a3.6 3.6 0 0 1 .5-6ZM51.6 68h8.4v11a3.6 3.6 0 0 1 .5 6h-6.4a2.5 2.5 0 0 1-2.5-2.5Z', c.skin, 1)
        + p('M50 41C61 41 66.5 47 68 56L70.5 72Q71 76 67 76.5Q50 79 33 76.5Q29 76 29.5 72L32 56C33.5 47 39 41 50 41Z', 'blue-base', 1)
        + H.back(p, c.hair),
      costume: () => K.costume(p, a),
      detail: () => K.detail(p, a),
      face: () => p(oval(50, 29, 15, 14), c.skin, 1, ['bg-circle', 0.75]) + H.front(p, c.hair)
        + p(oval(44.4, 29.4, 1.7, 1.9) + oval(55.6, 29.4, 1.7, 1.9), 'ink', 1, ['ink', 0.35]) + p('M46.4 33Q50 37.4 53.6 33Q50 35.2 46.4 33Z', 'ink', 1, ['ink', 0.35]),
      /* 持ち物と、それを持つ手。手は丸いミトン形で、反対の手はマントの前に添える */
      item: () => p('M64 48Q72 48 76 55L71 61Q66 56 62 56Z', 'blue-base', 1) + ITEM[c.item](p, stage) + p(oval(73, 58, 4.4, 4), c.skin, 1) + p(oval(36.5, 63, 4.4, 4), c.skin, 1),
    };
    const g = LAYERS.filter((l) => stage >= l.from).map((l) => `<g class="pf-${l.name}">${draw[l.name]()}</g>`).join('');
    const size = stage === 1 ? ` transform="translate(${50 * (1 - SMALL)} ${85 * (1 - SMALL)}) scale(${SMALL})" opacity="0.75"` : '';
    return `<svg class="pl-char" viewBox="0 0 100 100" role="img" aria-label="${name}" data-stage="${stage}"><g${size}>${g}</g></svg>`;
  }

  const api = { scene, isDocument, figure, shelf, character, cast: Object.keys(CAST), LAYERS };
  root.PastelFigure = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
