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
     全員が同じ骨格・同じ目の形・同じ口。著者ごとに決めるのは CAST の1行（肌・髪・衣の主色・差し色・衣・持ち物・土地・視線・目の開き方）だけで、出し分けは LAYERS の共通の規則がする。
     画布は 100×100、足元は y=85（下から15%）、高さは 頭：胴：脚＝7：2：1（頭 y5–60.6、胴 –77.4、脚 –85）、頭は幅70の楕円、首は無い。腕と脚は太さ3.6の棒。線・グラデーションは使わず、色面だけで描く。
     色は css/tokens.css の --pastel-fig-* だけ。段階1は encounter の単色の影で、顔・目・マントだけを淡い面で示し、全体を opacity で薄くする。
     いまはユスティノスだけ（第1段の見本。棚にはまだ出さない）。本人の確認の後、残りの著者を CAST に足して、上の姿と置き換える。 */
  const LAYERS = [   /* 奥から順。from＝出し始める段階 */
    { name: 'ground', from: 4 }, { name: 'land', from: 4 }, { name: 'books', from: 4 },
    { name: 'shadow', from: 1 }, { name: 'base', from: 1 }, { name: 'costume', from: 1 }, { name: 'detail', from: 3 },
    { name: 'face', from: 1 }, { name: 'item', from: 2 },
  ];
  const ACCENT = [0, 1, 0.78, 0.86, 0.93, 1];  /* 差し色の濃さ。100% で一番はっきりする */
  const SMALL = 0.74;                          /* 段階1の大きさ。2からは全員同じ大きさで、頭の高さが揃う */

  /* 目：gaze は瞳の寄る向き、eyelid は上まぶたの下りる深さ（白目の高さに対する割合）。見分けの手がかりで、性格の説明ではない */
  const GAZE = { front: [0, 0], side: [1.7, 0.3], down: [0, 2.3] };
  const EYELID = { open: 0, half: 0.36 };

  /* p(形, 色の名前, 濃さ, 段階1での描き方, 部位)。部位は data-part に出し、骨格の検査が測る。段階1での描き方：省けば encounter の影、[色, 濃さ] ならその淡い面、null なら描かない */
  const COSTUME = {
    /* 哲学者のマント：片方の肩から斜めに掛ける */
    mantle: {
      costume: (p, a) => { const d = 'M57 55L61.5 62L64.5 74Q65 76.5 62 76.8Q54 77.6 46.5 77.3C45 72 41.5 68.2 36.9 67.6L38.5 62Q40 57 43 55Z'; return p(d, 'paper', 1, null) + p(d, a.accent, a.depth, ['bg-circle', 0.4]); },
      detail: (p) => p('M36.9 67.6C41.5 68.2 45 72 46.5 77.3L49.4 77.4C48 70.6 43.4 66 37.5 65.2Z', 'paper') + p('M49.4 77.4Q56 77.4 62 76.8Q65 76.5 64.5 74L64.3 73.4Q56 75 48.8 75Z', 'paper'),
    },
  };
  const HAIR = {
    /* 横に流した短い髪と、丸い髭。間の頬は肌のまま空ける */
    bearded: (p, h) => p('M14.7 31A35.35 28.15 0 0 1 85.3 31Q79.6 28 78.4 21.4Q70.5 21.6 65.4 16Q52 25 31 20.4Q23 23.4 21 28.4Q19 31.4 14.7 31Z', h)
      + p('M17.6 44A35.35 28.15 0 0 0 82.4 44Q79 50.8 70 50.6Q59.6 52.6 50 50.8Q40.4 52.6 30 50.6Q21 50.8 17.6 44Z', h),
  };
  const ITEM = {
    /* 巻物：閉じたものを持ち、完成した姿でほどける */
    scroll: (p, stage, a) => {
      const edge = (y, h) => p(`M74.4 ${y}h15v${h}h-15Z`, 'hair-3');   /* 白い面の上でも紙の形が見えるように、一回り大きい面を敷く */
      const sheet = (y, h) => edge(y, h) + p(`M75.6 ${y}h12.6v${h}h-12.6Z`, 'paper');
      const rod = (y) => p(`M73.4 ${y}h17a2.4 2.4 0 0 1 0 4.8h-17a2.4 2.4 0 0 1 0-4.8Z`, 'wood');
      const text = (y, w) => p(`M78.4 ${y}h${w}v2h-${w}Z`, 'hair-3');
      return stage === 5
        ? sheet(54, 26) + text(59, 7.4) + text(72.4, 7.4) + text(76, 4.4) + rod(51) + rod(79)
        : sheet(56, 20) + p('M74.4 63.4h15v6h-15Z', 'paper') + p('M74.4 63.4h15v6h-15Z', a.accent, a.depth) + rod(53) + rod(74);
    },
  };
  const LANDSCAPE = {
    hills: (p) => p('M7.5 70Q20 44 35 62Q52 38 70 58Q82 48 92.5 70A47 47 0 0 1 7.5 70Z', 'blue-light') + p('M6.2 67Q28 61 50 69T93.8 67A47 47 0 0 1 6.2 67Z', 'blue-base', 0.35),
  };
  const CAST = {   /* 鍵は索引の author_ja */
    'ユスティノス': { skin: 'skin-2', hair: 'hair-1', beard: 'bearded', cloth: 'blue-base', accent: 'accent-terracotta', costume: 'mantle', item: 'scroll', land: 'hills', gaze: 'side', eyelid: 'open' },
  };

  /* look は検査用：視線と目の開き方だけを差し替えて描く */
  function character(name, stage, look) {
    const c = CAST[name] && { ...CAST[name], ...look };
    if (!c || !(stage >= 1 && stage <= 5)) return '';
    const p = (d, color, o = 1, first, part) => {
      if (stage === 1 && first === null) return '';
      const [fill, op] = stage === 1 ? first || ['encounter', 1] : [color, o];
      return `<path${part ? ` data-part="${part}"` : ''} fill-rule="evenodd" d="${d}" fill="var(--pastel-fig-${fill})"${op === 1 ? '' : ` opacity="${op}"`}/>`;
    };
    const oval = (x, y, rx, ry) => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
    /* 腕と脚：両端の丸い、太さ3.6の棒 */
    const bar = (x1, y1, x2, y2) => { const l = Math.hypot(x2 - x1, y2 - y1), n = (v) => +v.toFixed(2), u = n((y1 - y2) / l * 1.8), v = n((x2 - x1) / l * 1.8), e = [n(x2 - x1), n(y2 - y1)]; return `M${n(x1 - u)} ${n(y1 - v)}l${e[0]} ${e[1]}a1.8 1.8 0 0 1 ${2 * u} ${2 * v}l${-e[0]} ${-e[1]}a1.8 1.8 0 0 1 ${-2 * u} ${-2 * v}Z`; };
    const head = oval(50, 32.8, 35, 27.8), [gx, gy] = GAZE[c.gaze], lid = EYELID[c.eyelid], ly = +(26.75 + 15.7 * lid).toFixed(2), lw = +(5.9 * Math.sqrt(1 - (1 - 2 * lid) ** 2)).toFixed(2);
    /* 目：縦長の白目（11.2×15.7＝頭の幅の16%・22%）、その半分の幅の瞳、光の点1つ。まぶたは肌の色の面で上から覆う */
    const eye = (x) => p(oval(x, 34.6, 5.6, 7.85), 'eye-white', 1, ['eye-white', 0.7], 'eye')
      + p(oval(x + gx, 35.2 + gy, 2.9, 4.1), 'ink', 1, ['ink', 0.35], 'pupil') + p(oval(x + gx - 0.9, 33.5 + gy, 1.05, 1.25), 'eye-white', 1, null, 'light')
      + (lid ? p(`M${+(x - lw).toFixed(2)} ${ly}A5.9 8.15 0 0 1 ${+(x + lw).toFixed(2)} ${ly}q${-lw} -1.6 ${-2 * lw} 0Z`, c.skin, 1, ['encounter', 0.45], 'lid') : '');
    const H = HAIR[c.beard], K = COSTUME[c.costume], a = { accent: c.accent, depth: ACCENT[stage] };
    const draw = {
      ground: () => p(oval(50, 50, 47, 47), 'bg-circle', 1),
      land: () => LANDSCAPE[c.land](p),
      /* 棚の本：80% で並び始め、100% で増える */
      books: () => [['blue-deep', 15], ['paper', 12], ['blue-base', 16], ['hair-4', 13], ['blue-deep', 14]].slice(0, stage === 5 ? 5 : 3)
        .map(([color, h], i) => p(`M${+(12 + i * 3.4).toFixed(1)} ${75 - h}h3v${h}h-3Z`, color, 1)).join('') + p('M11.4 75h19v2.2h-19Z', 'wood', 1),
      shadow: () => p(oval(50, 86, 17, 2.6), 'shadow', 1, ['shadow', 0.8]),
      base: () => p(bar(45, 75, 45, 82.4), c.skin, 1, undefined, 'leg') + p(bar(55, 75, 55, 82.4), c.skin, 1, undefined, 'leg')
        + p(oval(44, 83.2, 4.4, 1.8) + oval(56, 83.2, 4.4, 1.8), c.skin, 1, undefined, 'foot')
        + p(bar(40.6, 63.4, 33, 70), c.cloth, 1, undefined, 'arm') + p(oval(32, 71, 3.2, 3), c.skin, 1, undefined, 'hand')
        + p('M50 55C57 55 60 58 61.5 62L64.5 74Q65 76.5 62 76.8Q50 78 38 76.8Q35 76.5 35.5 74L38.5 62C40 58 43 55 50 55Z', c.cloth, 1, undefined, 'body')
        + p(head, c.skin, 1, undefined, 'head'),
      costume: () => K.costume(p, a),
      detail: () => K.detail(p, a),
      face: () => p(head, c.skin, 1, ['bg-circle', 0.7]) + H(p, c.hair)
        + p(oval(26.4, 45.6, 4, 2.6), 'cheek', 0.75, null) + p(oval(73.6, 45.6, 4, 2.6), 'cheek', 0.75, null)
        + eye(39) + eye(61) + p('M46.4 45Q50 49.8 53.6 45Q50 47 46.4 45Z', 'ink', 1, ['ink', 0.35], 'mouth'),
      /* 持ち物と、それを持つ腕と手。手は小さな丸いミトン形 */
      item: () => p(bar(60, 64.4, 74, 67.6), c.cloth, 1, undefined, 'arm') + ITEM[c.item](p, stage, a) + p(oval(76, 68, 3.4, 3.2), c.skin, 1, undefined, 'hand'),
    };
    const g = LAYERS.filter((l) => stage >= l.from).map((l) => `<g class="pf-${l.name}">${draw[l.name]()}</g>`).join('');
    const size = stage === 1 ? ` transform="translate(${50 * (1 - SMALL)} ${85 * (1 - SMALL)}) scale(${SMALL})" opacity="0.75"` : '';
    return `<svg class="pl-char" viewBox="0 0 100 100" role="img" aria-label="${name}" data-stage="${stage}"><g${size}>${g}</g></svg>`;
  }

  const api = { scene, isDocument, figure, shelf, character, cast: Object.keys(CAST), CAST, GAZE, EYELID, LAYERS };
  root.PastelFigure = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
