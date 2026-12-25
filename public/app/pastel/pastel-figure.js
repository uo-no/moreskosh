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

  const api = { scene, isDocument, figure, shelf };
  root.PastelFigure = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
