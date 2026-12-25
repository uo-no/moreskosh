/*
 * pastel-figure.js — PasteL の証人（著者・文書）のキャラと、文書の棚の絵（キュー #851・#852）。window.PastelFigure を公開する。SVG の文字列を返すだけで、DOM と通信は持たない。
 *
 * 直すときは、まず下の CAST を見る。著者ごとに決めることは CAST の1行だけで、形の部品（髪・髭・衣・持ち物・土地）はその下の表から名前で選ぶ。
 * 段階（1〜5）・割合・「次が近い」は pastel-collection.js が決める。ここは形にするだけで、数字も言葉も出さない。
 *
 * 決めごと（docs/development/pastel-page.md §5-8）
 *   - 肖像ではない。髪・髭・肌・視線・目の開き方は見分けの手がかりで、史実や性格の説明ではない。光輪と、殉教を飾る小道具は描かない。
 *   - 書いた人の分からない文書（body: scroll・open・letter）は、人でなく書物のキャラにする。骨格・目・口は人と同じ。
 *   - 画布は 100×100、足元は y=85、高さは 頭：胴：脚＝7：2：1、頭の幅は70。腕と脚は太さ3.6の棒。線・グラデーションは使わず、色面だけで描く。
 *   - 形は2つ。小さい形（character・face・silhouette）は棚・顔の列・32px 用で、単純な骨格のまま見分けやすさを優先する。大きい形（scene）は場面カード・声・一覧用で、
 *     ポーズを取り、足場や持ち物と重なる。陰影は、基調色と、対応する陰影の色の面（SHADE）の2段階まで。ポーズは持ち物と土地に結びつく動きだけにし、性格を足さない。
 *   - 色は css/tokens.css の --pastel-fig-* だけ（小さい形は、陰影とクリームを除いた29色）。髪（書物は巻き軸）・衣・差し色の組み合わせは、ほかと重ねない。砂色はヨセフスだけ。
 */
(function (root) {
  'use strict';

  /* ═════════ 著者ごとの定義。鍵は索引の author_ja ═════════
     body 頭の形／skin 肌（書物は紙）／hair 髪の色（書物は巻き軸）／cloth 衣の主色／accent 差し色／top 髪型／beard 髭／costume 衣／detail 衣の細部（2つまで）
     item 持ち物／extra 100% で足す2つ目（無くてよい）／land 土地／pose 大きい形のポーズ（下の POSE）／gaze 視線（front・side・down）／eyelid 目の開き方（open・half）／cheek 頬の濃さ */
  const CAST = {
    'ローマのクレメンス': { body: 'head', skin: 'skin-2', hair: 'hair-4', cloth: 'blue-deep', accent: 'accent-ochre', top: 'crop', beard: 'short', costume: 'toga', detail: ['fold', 'hem'], item: 'roll', land: 'columns', pose: 'offer', gaze: 'front', eyelid: 'open', cheek: 0.7 },
    'バルナバ（帰属）': { body: 'scroll', skin: 'paper', hair: 'hair-3', cloth: 'blue-light', accent: 'accent-taupe', costume: 'ribbon', detail: ['knot', 'hem'], item: 'boxes', land: 'plain', pose: 'hug', gaze: 'side', eyelid: 'open', cheek: 0.55 },
    'アンティオキアのイグナティオス': { body: 'head', skin: 'skin-2', hair: 'hair-2', cloth: 'blue-light', accent: 'accent-rose', top: 'long', beard: 'pointed', costume: 'cape', detail: ['clasp', 'hem'], item: 'staff', extra: 'letters', land: 'river', pose: 'walk', gaze: 'side', eyelid: 'open', cheek: 0.6 },
    'スミルナのポリュカルポス': { body: 'head', skin: 'skin-2', hair: 'hair-4', cloth: 'blue-base', accent: 'accent-teal', top: 'bald', beard: 'flowing', costume: 'robe', detail: ['hem'], item: 'cane', land: 'harbor', pose: 'quay', gaze: 'front', eyelid: 'half', cheek: 0.85 },
    'ヘルマス': { body: 'head', skin: 'skin-3', hair: 'hair-1', cloth: 'blue-light', accent: 'accent-sage', top: 'curls', beard: 'none', costume: 'robe', detail: ['belt', 'hem'], item: 'crook', extra: 'sheep', land: 'field', pose: 'sheep', gaze: 'side', eyelid: 'open', cheek: 0.6 },
    'クレメンス第二（匿名）': { body: 'open', skin: 'paper', hair: 'hair-2', cloth: 'blue-base', accent: 'accent-rose', costume: 'ribbon', detail: ['knot', 'hem'], item: 'sheet', land: 'plain', pose: 'peek', gaze: 'down', eyelid: 'open', cheek: 0.6 },
    'ディダケー（匿名）': { body: 'scroll', skin: 'paper', hair: 'hair-1', cloth: 'blue-base', accent: 'accent-sage', costume: 'ribbon', detail: ['knot', 'hem'], item: 'signpost', land: 'fork', pose: 'lean', gaze: 'side', eyelid: 'open', cheek: 0.6 },
    'ディオグネトスへの手紙（匿名）': { body: 'letter', skin: 'paper', hair: 'hair-3', cloth: 'blue-deep', accent: 'accent-terracotta', costume: 'ribbon', detail: ['knot', 'hem'], item: 'letter', land: 'plain', pose: 'embrace', gaze: 'front', eyelid: 'open', cheek: 0.6 },
    'ポリュカルポス殉教録（匿名）': { body: 'scroll', skin: 'paper', hair: 'hair-2', cloth: 'blue-deep', accent: 'accent-lavender', costume: 'ribbon', detail: ['knot', 'hem'], item: 'quill', land: 'harbor', pose: 'write', gaze: 'down', eyelid: 'half', cheek: 0.5 },
    'ユスティノス': { body: 'head', skin: 'skin-2', hair: 'hair-1', cloth: 'blue-base', accent: 'accent-terracotta', top: 'swept', beard: 'round', costume: 'mantle', detail: ['fold', 'hem'], item: 'scroll', land: 'hills', pose: 'point', gaze: 'side', eyelid: 'open', cheek: 0.75 },
    'リヨンのイレナイオス': { body: 'head', skin: 'skin-1', hair: 'hair-2', cloth: 'blue-light', accent: 'accent-slate', top: 'bowl', beard: 'square', costume: 'panel', detail: ['clasp', 'hem'], item: 'volumes', land: 'river', pose: 'thread', gaze: 'front', eyelid: 'open', cheek: 0.75 },
    'アレクサンドリアのクレメンス': { body: 'head', skin: 'skin-2', hair: 'hair-3', cloth: 'blue-deep', accent: 'accent-taupe', top: 'waves', beard: 'wavy', costume: 'sash', detail: ['clasp', 'hem'], item: 'lamp', extra: 'lectern', land: 'lighthouse', pose: 'lectern', gaze: 'side', eyelid: 'half', cheek: 0.65 },
    'オリゲネス': { body: 'head', skin: 'skin-3', hair: 'hair-1', cloth: 'blue-deep', accent: 'accent-lavender', top: 'peak', beard: 'chin', costume: 'cape', detail: ['clasp', 'hem'], item: 'hexapla', extra: 'inkpot', land: 'sea', pose: 'pile', gaze: 'down', eyelid: 'open', cheek: 0.55 },
    'ヨセフス': { body: 'head', skin: 'skin-2', hair: 'hair-2', cloth: 'sand-base', accent: 'sand-deep', top: 'band', beard: 'full', costume: 'mantle', detail: ['fold', 'hem'], item: 'scroll', land: 'walls', pose: 'wall', gaze: 'front', eyelid: 'half', cheek: 0.65, tone: 'sand' },
  };

  /* ═════════ 共通の規則 ═════════ */
  const LAYERS = [   /* 奥から順。from＝出し始める段階 */
    { name: 'ground', from: 4 }, { name: 'water', from: 1 }, { name: 'land', from: 4 }, { name: 'books', from: 4 }, { name: 'rim', from: 5 },
    { name: 'shadow', from: 1 }, { name: 'extra', from: 5 }, { name: 'base', from: 1 }, { name: 'costume', from: 1 }, { name: 'detail', from: 3 },
    { name: 'face', from: 1 }, { name: 'item', from: 2 },
  ];
  const ACCENT = [0, 1, 0.78, 0.86, 0.93, 1];   /* 差し色の濃さ。100% で一番はっきりする */
  const SMALL = 0.74;                           /* 段階1の大きさ。2からは全員同じ大きさで、頭の高さが揃う */
  const NEXT = 0.25;                            /* 次の段階の影の濃さ */
  const TONE = {   /* 背景の色。砂色はヨセフスだけ */
    blue: { ground: 'bg-circle', water: 'blue-light', land: 'blue-light', deep: 'blue-base', books: ['blue-deep', 'paper', 'blue-base', 'hair-4', 'blue-deep'], still: 'encounter' },
    sand: { ground: 'sand-light', water: 'sand-base', land: 'sand-base', deep: 'sand-deep', books: ['sand-deep', 'paper', 'sand-base', 'hair-4', 'sand-deep'], still: 'sand-base' },
  };
  const GAZE = { front: [0, 0], side: [1.7, 0.3], down: [0, 2.3] };   /* 瞳の寄る向き */
  const EYELID = { open: 0, half: 0.3 };                             /* 上まぶたの下りる深さ（白目の高さに対する割合） */

  /* ═════════ 形の道具 ═════════ */
  const n2 = (v) => +v.toFixed(2);
  const oval = (x, y, rx, ry) => `M${n2(x - rx)} ${y}a${rx} ${ry} 0 1 0 ${n2(rx * 2)} 0a${rx} ${ry} 0 1 0 ${n2(-rx * 2)} 0Z`;
  const box = (x, y, w, h, r = 0) => (r ? `M${n2(x + r)} ${y}h${n2(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n2(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${n2(2 * r - w)}a${r} ${r} 0 0 1 ${-r} ${-r}v${n2(2 * r - h)}a${r} ${r} 0 0 1 ${r} ${-r}Z` : `M${x} ${y}h${w}v${h}h${-w}Z`);
  /* 両端の丸い棒。腕・脚・杖 */
  const bar = (x1, y1, x2, y2, w = 3.6) => { const r = w / 2, l = Math.hypot(x2 - x1, y2 - y1), u = n2((y1 - y2) / l * r), v = n2((x2 - x1) / l * r), e = [n2(x2 - x1), n2(y2 - y1)]; return `M${n2(x1 - u)} ${n2(y1 - v)}l${e[0]} ${e[1]}a${r} ${r} 0 0 1 ${n2(2 * u)} ${n2(2 * v)}l${-e[0]} ${-e[1]}a${r} ${r} 0 0 1 ${n2(-2 * u)} ${n2(-2 * v)}Z`; };
  /* 左右を裏返す（大文字の M L C Q Z だけで書いた形に使う） */
  const flip = (d) => d.replace(/(-?[\d.]+)[ ,](-?[\d.]+)/g, (_, x, y) => `${n2(100 - x)} ${y}`);
  /* 頭の縁（髪と髭が乗る、頭より少し大きい楕円）：高さ y での左右の端 */
  const RX = 35.35, RY = 28.15, edge = (y) => RX * Math.sqrt(1 - ((y - 32.8) / RY) ** 2), L = (y) => n2(50 - edge(y)), R = (y) => n2(50 + edge(y));
  const cap = (y, inner) => `M${L(y)} ${y}A${RX} ${RY} 0 ${y > 32.8 ? 1 : 0} 1 ${R(y)} ${y}${inner}Z`;   /* 頭の上側。inner は右端から左端へ戻る内側の線 */
  const jaw = (y, inner) => `M${L(y)} ${y}A${RX} ${RY} 0 0 0 ${R(y)} ${y}${inner}Z`;                    /* 頭の下側 */

  /* ═════════ 頭の形。書物は、人と同じ大きさの頭が、巻物・開いた巻物・手紙になる ═════════ */
  const BODY = {
    head: { shape: oval(50, 32.8, 35, 27.8) },
    scroll: { shape: 'M20 5H80A5 5 0 0 1 80 15H78.6Q81.4 33 78.6 50.6H80A5 5 0 0 1 80 60.6H20A5 5 0 0 1 20 50.6H21.4Q18.6 33 21.4 15H20A5 5 0 0 1 20 5Z', top: (p, h) => p(box(15, 5, 70, 10, 5) + box(15, 50.6, 70, 10, 5), h) },
    open: { shape: 'M15 10A5 5 0 0 1 25 10V11.4Q50 8 75 11.4V10A5 5 0 0 1 85 10V55.6A5 5 0 0 1 75 55.6V54.2Q50 57.6 25 54.2V55.6A5 5 0 0 1 15 55.6Z', top: (p, h, a) => p(box(15, 5, 10, 55.6, 5) + box(75, 5, 10, 55.6, 5), h) + p('M31 14.6Q50 11.6 69 14.6V17Q50 14 31 17ZM31 19.4Q50 16.4 61 18V20.4Q50 18.8 31 21.8Z', 'hair-3') + p('M66 54.9Q69 54.8 72 54.5V62L69 59.6L66 62.4Z', a.accent, a.depth) },
    letter: { shape: box(15, 5, 70, 55.6, 9), top: (p, h, a) => p('M24 5H76A9 9 0 0 1 84.4 10.8L54 24.4Q50 26 46 24.4L15.6 10.8A9 9 0 0 1 24 5Z', h) + p(oval(50, 20.6, 5.4, 5), a.accent, a.depth) },
  };

  /* ═════════ 髪型と髭 ═════════ */
  const TOP = {
    swept: cap(31, 'Q79.6 28 78.4 21.4Q70.5 21.6 65.4 16Q52 25 31 20.4Q23 23.4 21 28.4Q19 31.4 14.69 31'),
    crop: cap(27, 'Q80 26 78.5 19q-4.75 4.6 -9.5 .4q-4.75 4 -9.5 -.6q-4.75 4 -9.5 0q-4.75 4 -9.5 0q-4.75 4.6 -9.5 .6q-4.75 4.2 -9.5 -.4Q20 26 15.02 27'),
    long: cap(47, 'Q75.4 42 77.6 31Q73 17.6 50 12.6Q27 17.6 22.4 31Q24.6 42 19.52 47'),
    bald: 'M20.4 17.4Q14.6 24 14.8 33Q15.2 40 18.4 45Q24 43 23.4 36Q21 27 24.6 20.6Q23.4 17.6 20.4 17.4Z' + flip('M20.4 17.4Q14.6 24 14.8 33Q15.2 40 18.4 45Q24 43 23.4 36Q21 27 24.6 20.6Q23.4 17.6 20.4 17.4Z'),
    curls: [[17.6, 27, 6], [21, 18.4, 6.8], [29.4, 11.6, 7.2], [39.6, 8.6, 7.4], [50, 8.6, 7.6], [60.4, 8.6, 7.4], [70.6, 11.6, 7.2], [79, 18.4, 6.8], [82.4, 27, 6], [36, 15.4, 6.4], [50, 15.6, 6.8], [64, 15.4, 6.4]].map(([x, y, r]) => oval(x, y, r, r)),
    bowl: cap(33, 'Q79.6 32 79 24.6Q78.4 20.4 73 20.2Q50 23 27 20.2Q21.6 20.4 21 24.6Q20.4 32 14.65 33'),
    waves: [cap(29, 'Q80 27 78.6 20.6Q74 24.6 68.6 19.4Q63 23.6 56.6 17.2Q48 23.4 40.4 18Q34 24 28 19.6Q23.6 24.6 21 25.6Q19 29 14.8 29'), oval(37, 7.6, 8, 5), oval(52, 5.8, 9, 4.6), oval(66, 8.4, 7.6, 4.8)],
    peak: cap(26, 'Q79.4 23 77 17Q70 11.6 62.6 13.6Q56 16 50 22.8Q44 16 37.4 13.6Q30 11.6 23 17Q20.6 23 15.17 26'),
    band: cap(30, 'Q79.6 28 78 22Q64 25 50 25T22 22Q20.4 28 14.73 30'),
  };
  const BEARD = {
    none: null,
    short: jaw(47, 'Q78 52.8 70 54.2Q59 56.4 50 53.4Q41 56.4 30 54.2Q22 52.8 19.52 47'),
    round: jaw(44, 'Q79 50.8 70 50.6Q59.6 52.6 50 50.8Q40.4 52.6 30 50.6Q21 50.8 17.6 44'),
    pointed: 'M19 46.4Q24 58 37 62.4Q45 65 50 71Q55 65 63 62.4Q76 58 81 46.4Q76.4 51.6 69 51.2Q59 53 50 50.6Q41 53 31 51.2Q23.6 51.6 19 46.4Z',
    flowing: 'M17.6 43Q22 55 34 60Q39 66 44.6 68Q47.6 69 50 72.4Q52.4 69 55.4 68Q61 66 66 60Q78 55 82.4 43Q77 50 68 50.6Q59 53 50 49.8Q41 53 32 50.6Q23 50 17.6 43Z',
    square: 'M17.6 44Q20 55 30 60.6Q31 67.4 38 67.4H62Q69 67.4 70 60.6Q80 55 82.4 44Q78 51.2 69 51Q59 53 50 50.8Q41 53 31 51Q22 51.2 17.6 44Z',
    wavy: 'M18.6 46Q21 54 28.4 56.2Q30.6 62.4 37.4 61.4Q41.4 66.4 46 63.4Q50 67.4 54 63.4Q58.6 66.4 62.6 61.4Q69.4 62.4 71.6 56.2Q79 54 81.4 46Q77 51.4 69 51.2Q59.6 53.4 50 50.8Q40.4 53.4 31 51.2Q23 51.4 18.6 46Z',
    chin: 'M36 52.4Q43 53.4 50 50.8Q57 53.4 64 52.4Q64.4 60 57 63.4Q53 65.6 50 68.4Q47 65.6 43 63.4Q35.6 60 36 52.4Z',
    full: 'M15.6 40Q17 53 28 59.4Q36 64.6 50 65.4Q64 64.6 72 59.4Q83 53 84.4 40Q80.6 49.6 71 50.2Q59.6 52.8 50 50.6Q40.4 52.8 29 50.2Q19.4 49.6 15.6 40Z',
  };

  /* ═════════ 衣（差し色の大きな面）と、その細部 ═════════ */
  const TORSO = 'M50 55C57 55 60 58 61.5 62L64.5 74Q65 76.5 62 76.8Q50 78 38 76.8Q35 76.5 35.5 74L38.5 62C40 58 43 55 50 55Z';
  const DRAPE = 'M57 55L61.5 62L64.5 74Q65 76.5 62 76.8Q54 77.6 46.5 77.3C45 72 41.5 68.2 36.9 67.6L38.5 62Q40 57 43 55Z';
  const FOLD = 'M36.9 67.6C41.5 68.2 45 72 46.5 77.3L49.4 77.4C48 70.6 43.4 66 37.5 65.2Z';
  const CAPE = 'M50 55C43 55 40 58 38.5 62L34.4 75Q34.4 77 37 77.2Q41 77.8 44 77.4L49.4 62Z';
  const COSTUME = {
    mantle: DRAPE, toga: flip(DRAPE), cape: CAPE + flip(CAPE),
    robe: 'M50 55C57 55 60 58 61.5 62L64 72.2Q50 74.6 36 72.2L38.5 62C40 58 43 55 50 55Z',
    panel: 'M41.6 56H58.4L60 77.1Q50 77.8 40 77.1Z',
    sash: 'M38.7 61.4Q42 56 48 55L64.4 72.6Q65.3 76.6 62 76.8L53.4 77.4Z',
    ribbon: 'M38.2 63Q50 65.2 61.8 63L63.7 71Q50 73.4 36.3 71Z',
  };
  const DETAIL = {
    fold: (c) => (c.costume === 'toga' ? flip(FOLD) : FOLD),
    hem: () => 'M35.7 73.2Q50 75.6 64.3 73.2L64.5 74Q65 76.5 62 76.8Q50 78 38 76.8Q35 76.5 35.5 74Z',
    clasp: () => oval(50, 64.6, 2.7, 2.5),
    belt: () => 'M37 67.4Q50 69.8 63 67.4L63.6 70Q50 72.4 36.4 70Z',
    knot: () => 'M50 66.4L43.4 62.8V71L50 67.8L56.6 71V62.8Z',
  };

  /* ═════════ 持ち物。hold＝持つ手の位置（省けば HOLD）。draw(p, 段階, a) ═════════ */
  const HOLD = [76, 68];
  const lines = (x, ys) => ys.map(([y, w]) => box(x, y, w, 2)).join('');
  const ITEM = {
    /* 巻物：閉じたものを持ち、完成した姿でほどける */
    scroll: { draw: (p, stage, a) => {
      const sheet = (y, h) => p(box(74.4, y, 15, h), 'hair-3') + p(box(75.6, y, 12.6, h), 'paper');   /* 白い面の上でも紙の形が見えるように、一回り大きい面を敷く */
      const rods = (y, z) => p(box(71, y, 21.8, 4.8, 2.4) + box(71, z, 21.8, 4.8, 2.4), 'wood');
      return stage === 5 ? sheet(54, 26) + p(lines(78.4, [[59, 7.4], [72.4, 7.4], [76, 4.4]]), 'hair-3') + rods(51, 79)
        : sheet(56, 20) + p(box(74.4, 63.4, 15, 6), 'paper') + p(box(74.4, 63.4, 15, 6), a.accent, a.depth) + rods(53, 74);
    } },
    /* 書簡：横にして紐で結んだ巻き */
    roll: { hold: [73, 70], draw: (p, stage, a) => p(box(68, 57, 28, 11, 5.5), 'hair-3') + p(box(69, 58, 26, 9, 4.5), 'paper') + p(oval(91.2, 62.5, 2.2, 3), 'hair-3') + p(box(79, 57, 5, 11) + 'M80 68h3l1.6 8.6l-3.1 -2l-3.1 2Z', a.accent, a.depth) },
    boxes: { hold: [79, 71], draw: (p, stage, a) => p(box(68, 57, 12.4, 12, 1.4), 'shadow') + p(box(66.8, 54, 14.8, 4.4, 1.4), 'encounter') + p(box(82, 55, 13, 14, 1.4), 'hair-3') + p(box(82.8, 55, 11.4, 13.2, 1), 'paper') + p(box(80.8, 51.4, 15.4, 5, 1.4) + box(87, 58, 3, 4.6), a.accent, a.depth) },
    staff: { hold: [85.4, 67], draw: (p, stage, a) => p(bar(83.6, 85, 88, 39, 3.4), 'wood') + p(oval(88.2, 37, 3.8, 3.8), 'wood') + p('M85.2 45.6L89.6 46L89.2 50L84.8 49.6Z', a.accent, a.depth) },
    cane: { hold: [80, 63], draw: (p, stage, a) => p(bar(80, 60, 80, 85, 3.6), 'wood') + p(box(72, 56.4, 15.6, 5, 2.5), 'wood') + p(box(78.2, 70, 3.6, 4), a.accent, a.depth) },
    crook: { hold: [84.4, 67], draw: (p, stage, a) => p(bar(83, 85, 86, 41, 3.4), 'wood') + p('M84.3 42.4C82 29 97.4 27.6 97.2 38.6Q96.8 43 92.8 43Q91 42.6 91.4 40.6Q94 40.4 93.8 37.8C93.2 32.6 86.4 34 87.7 42.4Z', 'wood') + p('M84 47L87.4 47.2L87.1 51.4L83.7 51.2Z', a.accent, a.depth) },
    sheet: { draw: (p, stage, a) => p(box(72.4, 53, 21, 24, 1.6), 'hair-3') + p(box(73.6, 54.2, 18.6, 21.6, 1), 'paper') + p(box(76, 57, 5, 5), a.accent, a.depth) + p(lines(83, [[57, 6.6], [60.4, 6.6]]) + lines(80.6, [[65, 9], [68.6, 9], [72, 6]]), 'hair-3') },
    signpost: { hold: [84, 70], draw: (p, stage, a) => p(box(82.4, 38, 3.4, 47.4, 1.2), 'wood') + p('M73 41H92.6V49H73L69 45Z', a.accent, a.depth) + p('M76 52H93.6L98 56.2L93.6 60.4H76Z', 'hair-3') + p('M77 53H93.2L96.6 56.2L93.2 59.4H77Z', 'paper') },
    letter: { hold: [75, 71], draw: (p, stage, a) => p(box(70, 54.6, 26, 18, 1.8), 'hair-3') + p(box(71, 55.6, 24, 16, 1.2), 'paper') + p('M71 55.6H95L83 65.6Z', 'hair-4') + p('M71 55.6L83 64.4L95 55.6V57.4L83 66.4L71 57.4Z', 'hair-3') + p(oval(83, 65, 3.9, 3.7), a.accent, a.depth) },
    quill: { hold: [77, 69], draw: (p, stage, a) => p('M76.4 80L78.8 63Q78.4 46 95 36.6Q98.4 53 82 65L78 80.4Z', a.accent, a.depth) + p('M76.4 80.4L79.4 63Q82 52 91.4 43Q85 54 81.4 64L78 80.8Z', 'paper') + p('M76 83.4L76.6 77.4L79 78Z', 'ink') },
    /* 五巻の書物と、つなぐ糸 */
    volumes: { hold: [73.4, 70.6], draw: (p, stage, a) => ['blue-deep', 'paper', 'hair-3', 'blue-deep', 'paper'].map((c, i) => p(box(71 + [0, 1.4, -0.6, 1, 0][i], 52.4 + i * 4.8, 21, 4.3, 1), c)).join('') + p(box(85.6, 51.6, 2.2, 25.2) + 'M85.6 75.4H87.8Q88.4 80 92 82.4L90.6 84Q86 81.4 85.6 75.4Z', a.accent, a.depth) },
    lamp: { hold: [79, 71.4], draw: (p, stage, a) => p('M91.6 57.6Q86.6 51 92.4 43.4Q98 51.4 95 57.6Z', 'hair-3') + p('M92.2 57.4Q90.4 53.4 92.8 50Q95.2 54 94.2 57.4Z', 'paper') + p('M69 62A5 5 0 1 1 74 67.6Q71 67.6 69 62ZM71.6 62.4A2.4 2.4 0 1 0 73.8 60Q71.6 60.4 71.6 62.4Z', a.accent, a.depth) + p('M72 60.4H88Q91 60 91.4 57H96.4Q97 66.4 87 69.4H77Q72 67 72 60.4Z', a.accent, a.depth) + p(box(76, 69, 12, 2.6, 1.2), 'wood') },
    /* 六欄に分けた巻物 */
    hexapla: { hold: [73.4, 72], draw: (p, stage, a) => p(box(68, 53.4, 28, 19), 'hair-3') + p(box(68, 54.4, 28, 17), 'paper') + p([0, 2, 4].map((i) => box(71.2 + i * 3.8, 56.8, 2.6, 12.2)).join(''), a.accent, a.depth) + p([1, 3, 5].map((i) => box(71.2 + i * 3.8, 56.8, 2.6, 12.2)).join(''), 'hair-3') + p(box(65.4, 50.8, 4.4, 24, 2.2) + box(94, 50.8, 4.4, 24, 2.2), 'wood') },
  };
  /* 100% で左の足元に足す2つ目 */
  const EXTRA = {
    letters: (p, a) => p(box(13, 75, 17, 10.4, 1.2), 'hair-3') + p(box(14, 76, 15, 3.8) + box(14, 80.8, 15, 3.8), 'paper') + p(box(24.6, 75, 2, 10.4), a.accent, a.depth),
    sheep: (p) => p(bar(17.6, 80, 17.6, 85, 2.2) + bar(24.6, 80, 24.6, 85, 2.2), 'ink') + p([[15, 77.4, 4.4], [19.4, 74.8, 4.8], [24.6, 75.2, 4.6], [27, 79, 4], [21, 80, 5], [16, 80.4, 3.8]].map(([x, y, r]) => oval(x, y, r, r)), 'eye-white') + p(oval(12.2, 77, 3.4, 4.2), 'hair-4') + p(oval(11, 76.4, 0.8, 1.1), 'ink'),
    lectern: (p, a) => p(box(19.4, 72, 3.4, 12), 'wood') + p(box(13.6, 82.6, 15, 2.8, 1.2), 'wood') + p('M11 73.6L29 67.6L30 70.8L12 76.8Z', 'wood') + p('M12.6 71.4L27.4 66.4L28.4 69L13.4 74Z', 'paper') + p('M19.4 69.1L21 68.6L22.2 71.4L20.6 71.9Z', a.accent, a.depth),
    inkpot: (p, a) => p('M21 78L24.4 63Q30 58.6 32 58Q32 66 24 78Z', a.accent, a.depth) + p('M14.4 76.6H28.6V79.4H27.4Q30 85.4 26 85.4H17Q13 85.4 15.6 79.4H14.4Z', 'ink'),
  };

  /* ═════════ 土地。80% から、背景の円の中だけに描く。t＝背景の色。地名の分からない文書は、場所を示さない ═════════ */
  const WAVE = 'M6.2 67Q28 61 50 69T93.8 67A47 47 0 0 1 6.2 67Z', FLAT = 'M5.4 65Q50 69 94.6 65A47 47 0 0 1 5.4 65Z';
  const HILLS = 'M7.5 70Q20 44 35 62Q52 38 70 58Q82 48 92.5 70A47 47 0 0 1 7.5 70Z';
  const boat = (x) => `M${x} 48h13l-3 4.4h-7.4Z`, sail = (x) => `M${x + 6} 35v12h-5.4Z`;
  const both = (d) => d + flip(d);
  const LAND = {
    plain: (p, t) => p(FLAT, t.deep, 0.35),
    hills: (p, t) => p(HILLS, t.land) + p(WAVE, t.deep, 0.35),
    field: (p, t, c) => p(HILLS, t.land) + p(WAVE, c.accent, 0.4),
    columns: (p, t) => p(FLAT, t.deep, 0.35) + p(both('M7.4 38L15 38L15 67L7.4 67Z'), 'paper') + p(both('M6.4 34L16 34L16 38L6.4 38Z') + both('M6.4 64L16 64L16 68L6.4 68Z'), 'hair-4'),
    sea: (p, t) => p(FLAT, t.deep, 0.5) + p('M20 90q5 -3.4 10 0t10 0t10 0t10 0t10 0v2q-5 3.4 -10 0t-10 0t-10 0t-10 0t-10 0Z', t.land),
    harbor: (p, t) => p(FLAT, t.deep, 0.5) + p(boat(4.4), 'wood') + p(sail(4.4) + `M11.6 38v9h4.6Z`, 'paper') + p('M20 90q5 -3.4 10 0t10 0t10 0t10 0t10 0v2q-5 3.4 -10 0t-10 0t-10 0t-10 0t-10 0Z', t.land),
    lighthouse: (p, t, c) => p(FLAT, t.deep, 0.5) + p('M7.4 66L9 36H15.6L17.2 66Z', 'paper') + p('M8.3 49H16.2L16.6 54H8Z', c.accent, 0.8) + p(box(8, 31.6, 8.6, 5), 'hair-3') + p('M8 31.6L12.3 27.4L16.6 31.6Z', 'wood'),
    river: (p, t) => p(HILLS, t.land) + p(WAVE, t.deep, 0.25) + p('M58 72Q40 78 52 84T44 96.6L62 95.4Q58 90 66 85T70 71Z', t.deep, 0.7),
    /* 二つの道の分かれ道 */
    fork: (p, t) => p(FLAT, t.deep, 0.35) + p('M43 96.4L46 88Q40 79 14 74L20 70.4Q44 74 50 81Q56 74 80 70.4L86 74Q60 79 54 88L57 96.4Z', 'paper'),
    walls: (p, t) => p(both('M3.4 45H7V49H10.6V45H14.4V49H18V45H22V70H5Q3 60 3.4 45Z'), t.deep, 0.75) + p(both('M9 57Q12 52 15 57V68H9Z'), t.ground) + p(FLAT, t.land),
  };

  /* ═════════ 描く ═════════ */
  /* p(形, 色の名前, 濃さ, 段階1での描き方, 部位)。形は1つか、重なりを穴にしない配列。
     段階1での描き方：省けば encounter の影（差し色と紙は淡い面）、[色, 濃さ] ならその面、null なら描かない。部位は data-part に出し、骨格の検査が測る */
  const PALE = ['bg-circle', 0.55];
  const path = (d, fill, op, part) => `<path${part ? ` data-part="${part}"` : ''} fill-rule="evenodd" d="${d}" fill="var(--pastel-fig-${fill})"${op === 1 ? '' : ` opacity="${op}"`}/>`;
  const painter = (choose) => (d, color, o = 1, first, part) => { const x = choose(color, o, first); return x ? [].concat(d).map((s) => path(s, x[0], x[1], part)).join('') : ''; };
  const brush = (stage) => painter((color, o, first) => (stage > 1 ? [color, o] : first === null ? null : first || (/^accent|^sand|^paper/.test(color) ? PALE : ['encounter', 1])));

  const hair = (p, c, a) => (BODY[c.body].top ? BODY[c.body].top(p, c.hair, a) : p(TOP[c.top], c.hair) + (c.top === 'band' ? p('M20.6 14.6Q50 22 79.4 14.6L81.6 19Q50 27 18.4 19Z', a.accent, a.depth) : '') + (BEARD[c.beard] ? p(BEARD[c.beard], c.hair) : ''));
  const limb = (c) => (c.body === 'head' ? c.skin : c.hair);
  const sleeve = (c) => (c.cloth === 'blue-light' ? c.accent : c.cloth);   /* 水色の袖は背景の水色に溶けるので、差し色にする */
  /* 目・頬・口。小さい形と大きい形で同じ。
     目：縦長の白目（11.2×15.7＝頭の幅の16%・22%）、その半分の幅の瞳、光の点1つ。まぶたは肌の色の面で上から覆う。紙の上では白目が埋もれるので、一回り大きい面を敷く */
  function eyes(p, c, book) {
    const [gx, gy] = GAZE[c.gaze], lid = EYELID[c.eyelid], ly = n2(26.75 + 15.7 * lid), lw = n2(5.9 * Math.sqrt(1 - (1 - 2 * lid) ** 2)), ck = book ? 29.6 : 26.4;
    const eye = (x) => (book ? p(oval(x, 34.6, 6.7, 9), 'hair-3', 0.55, null) : '') + p(oval(x, 34.6, 5.6, 7.85), 'eye-white', 1, ['eye-white', 0.7], 'eye')
      + p(oval(x + gx, n2(35.2 + gy), 2.9, 4.1), 'ink', 1, ['ink', 0.35], 'pupil') + p(oval(x + gx - 0.9, n2(33.5 + gy), 1.05, 1.25), 'eye-white', 1, null, 'light')
      + (lid ? p(book ? `M${n2(x - 6.6)} ${ly}A6.9 9.2 0 0 1 ${n2(x + 6.6)} ${ly}q-6.6 -4 -13.2 0Z` : `M${n2(x - lw)} ${ly}A5.9 8.15 0 0 1 ${n2(x + lw)} ${ly}q${-lw} -4 ${n2(-2 * lw)} 0Z`, book ? 'hair-4' : c.skin, 1, ['encounter', 0.45], 'lid') : '');
    return p(oval(ck, 45.6, 4, 2.6), 'cheek', c.cheek, null) + p(oval(100 - ck, 45.6, 4, 2.6), 'cheek', c.cheek, null)
      + eye(39) + eye(61) + p('M46.4 45Q50 49.8 53.6 45Q50 47 46.4 45Z', 'ink', 1, ['ink', 0.35], 'mouth');
  }
  function layer(name, c, stage, ratio) {
    const p = brush(stage), a = { accent: c.accent, depth: ACCENT[stage] }, t = TONE[c.tone || 'blue'], shape = BODY[c.body].shape;
    const book = c.body !== 'head', item = ITEM[c.item], [hx, hy] = item.hold || HOLD;
    const long = !book && /pointed|flowing|square|wavy|full/.test(c.beard);   /* 長い髭の人は、腕を髭の下から出す */
    switch (name) {
      case 'ground': return p(oval(50, 50, 47, 47), t.ground);
      /* 水位：集めた割合の平方根。器の円を薄く敷き、満ちるほど色も濃くなる */
      case 'water': {
        if (ratio == null) return '';
        const f = Math.sqrt(Math.max(0, Math.min(1, ratio))), y = n2(97 - 94 * f), h = Math.sqrt(Math.max(0, 47 * 47 - (y - 50) ** 2));
        return path(oval(50, 50, 47, 47), t.ground, 0.5) + path(f > 0.999 ? oval(50, 50, 47, 47) : `M${n2(50 - h)} ${y}A47 47 0 ${y < 50 ? 1 : 0} 0 ${n2(50 + h)} ${y}Z`, t.water, n2(0.25 + 0.45 * f), 'water');
      }
      case 'land': return LAND[c.land](p, t, c);
      /* 棚の本：80% で並び始め、100% で増える */
      case 'books': return t.books.slice(0, stage === 5 ? 5 : 3).map((color, i) => { const h = [13, 10, 14, 11, 12][i]; return p(box(n2(5.6 + i * 3.4), 67.6 - h, 3, h), color); }).join('') + p(box(4.6, 67.6, 19, 2.2), 'wood');
      case 'rim': return p(oval(50, 50, 49.8, 49.8) + oval(50, 50, 47.4, 47.4), c.accent);
      case 'shadow': return p(oval(50, 86, 17, 2.6), 'shadow', 1, ['shadow', 0.8]);
      case 'extra': return c.extra ? EXTRA[c.extra](p, a) : '';
      case 'base': return p(bar(45, 75, 45, 82.4), limb(c), 1, undefined, 'leg') + p(bar(55, 75, 55, 82.4), limb(c), 1, undefined, 'leg')
        + p(oval(44, 83.2, 4.4, 1.8) + oval(56, 83.2, 4.4, 1.8), limb(c), 1, undefined, 'foot')
        + p(bar(40.6, 63.4, 33, 70), sleeve(c), 1, ['encounter', 1], 'arm') + p(oval(32, 71, 3.2, 3), limb(c), 1, undefined, 'hand')
        + p(TORSO, c.cloth, 1, ['encounter', 1], 'body') + p(shape, c.skin, 1, ['encounter', 1], 'head');
      case 'costume': return p(COSTUME[c.costume], 'paper', 1, null) + p(COSTUME[c.costume], a.accent, a.depth, ['bg-circle', 0.4]);
      case 'detail': return c.detail.map((k) => p(DETAIL[k](c), k === 'belt' ? 'wood' : 'paper')).join('');
      case 'face': return p(shape, c.skin, 1, ['bg-circle', 0.7]) + hair(p, c, a) + eyes(p, c, book);
      /* 持ち物と、それを持つ腕と手。手は小さな丸いミトン形 */
      case 'item': return p(bar(60, long ? 69 : 64.4, hx - 2, hy - 0.4), sleeve(c), 1, undefined, 'arm') + item.draw(p, stage, a) + p(oval(hx, hy, 3.4, 3.2), limb(c), 1, undefined, 'hand');
    }
    return '';
  }
  const small = (inner, op) => `<g transform="translate(${n2(50 * (1 - SMALL))} ${n2(85 * (1 - SMALL))}) scale(${SMALL})" opacity="${op}">${inner}</g>`;
  const svg = (cls, view, inner, name) => `<svg class="${cls}" viewBox="${view}" ${name ? `role="img" aria-label="${name}"` : 'aria-hidden="true"'} focusable="false">${inner}</svg>`;
  const ok = (name, stage) => Object.hasOwn(CAST, name) && stage >= 1 && stage <= 5;

  /* キャラ。o：{ ratio 集めた割合（渡すと水位を描く）, near 次の段階が近い（次に出るレイヤーを影で重ねる）, look 検査用：視線と目の開き方の差し替え } */
  function character(name, stage, o = {}) {
    if (!ok(name, stage)) return '';
    const c = { ...CAST[name], ...o.look };
    const g = (l) => (stage >= l.from ? `<g class="pf-${l.name}">${layer(l.name, c, stage, o.ratio)}</g>`
      : o.near && l.from === stage + 1 ? `<g class="pf-${l.name} is-next" opacity="${NEXT}">${layer(l.name, c, stage + 1)}</g>` : '');
    const back = LAYERS.filter((l) => l.name === 'water' && stage === 1).map(g).join('');   /* 段階1で縮めるのは姿だけ。水位は縮めない */
    const rest = LAYERS.filter((l) => !(l.name === 'water' && stage === 1)).map(g).join('');
    return svg('pl-char', '0 0 100 100', back + (stage === 1 ? small(rest, 0.75) : rest), name).replace('<svg ', `<svg data-stage="${stage}" `);
  }
  /* 顔（声の列）。色の付いた姿の、胸から上 */
  function face(name) {
    if (!ok(name, 2)) return '';
    return svg('pl-face', '12 0 76 76', ['base', 'costume', 'face'].map((l) => `<g class="pf-${l}">${layer(l, CAST[name], 2)}</g>`).join(''));
  }
  /* まだ出会っていない人の影：1色で、顔も持ち物も名前も無い */
  function silhouette(name) {
    if (!ok(name, 1)) return '';
    const c = CAST[name], p = painter(() => [TONE[c.tone || 'blue'].still, 1]);
    const base = layer('base', c, 2).replace(/ data-part="[^"]*"/g, '').replace(/fill="var\([^)]*\)"/g, `fill="var(--pastel-fig-${TONE[c.tone || 'blue'].still})"`);
    return svg('pl-still', '0 0 100 100', small(base + hair(p, c, { accent: c.accent, depth: 1 }), 0.6));
  }


  /* ═════════ 大きい形：ポーズを取り、足場・持ち物と重なる ═════════
     座標は小さい形と同じ 100×100 に、まわりの余白を足したもの。体と頭は同じ形のまま、傾けて置く */
  const SHADE = { 'skin-1': 'skin-1-shade', 'skin-2': 'skin-2-shade', 'skin-3': 'skin-3-shade', paper: 'paper-shade', wood: 'wood-shade', 'hair-4': 'hair-3', 'hair-3': 'hair-2', 'hair-2': 'hair-1', 'blue-light': 'blue-base', 'blue-base': 'blue-deep', 'sand-light': 'sand-base', 'sand-base': 'sand-deep' };
  const shadeOf = (color) => (/^accent/.test(color) ? color + '-shade' : SHADE[color] || null);   /* 一番濃い色（hair-1・blue-deep・sand-deep）には、陰影の面を足さない */
  /* 出会いの段階は、薄い面・encounter・陰影の shadow の3つだけにする。段階1で描く足場も同じ */
  const pale = painter((color, o, first) => (first === null ? null : /-shade$/.test(color) ? ['shadow', 1] : /^(skin|paper|accent|eye|sand-light|bg)/.test(color) ? ['bg-circle', 1] : ['encounter', 1]));
  const vivid = painter((color, o) => [color, o]);
  const g = (transform, inner) => `<g transform="${transform}">${inner}</g>`;
  /* 厚み：陰影の色で形を敷き、同じ形を左上へ少し縮めて基調色で重ねる */
  const thick = (p, d, color, o, [x, y], k = 0.94, part) => { const s = shadeOf(color); return s ? p(d, s, o, undefined, part) + g(`translate(${n2(x * (1 - k))} ${n2(y * (1 - k))}) scale(${k})`, p(d, color)) : p(d, color, o, undefined, part); };
  /* 上の面と前の面を持つ台 */
  const block = (p, x, y, w, top, h, color, rad = 2) => p(box(x, y, w, top + h, rad), shadeOf(color)) + p(box(x, y, w, top, rad), color);
  /* 両端に軸のある、横に広げた巻物。幅 w・高さ h、左上が原点 */
  const spread = (p, w, h, marks) => p(box(0, 0, w, h), 'paper') + p(box(0, h - 3, w, 3) + box(0, 0, 3.4, h) + box(w - 3.4, 0, 3.4, h), 'paper-shade') + marks
    + [-3, w - 2].map((x) => p(box(x, -2.4, 5, h + 4.8, 2.5), 'wood-shade') + p(box(x, -2.4, 3.2, h + 4.8, 1.6), 'wood')).join('');
  const ruled = (p, x, w, ys) => p(ys.map((y, i) => box(x, y, i === ys.length - 1 ? w * 0.6 : w, 1.8)).join(''), 'hair-3');
  const tome = (p, x, y, w, h, color) => p(box(x, y, w, h, 1.6), shadeOf(color) || 'ink') + p(box(x, y, w, h - 1.6, 1.4), color) + p(box(x + w - 7, y + 1, 7, h - 2.6), 'paper') + p(box(x + w - 7, y + h - 3, 7, 1.4), 'paper-shade');
  const card = (p, x = -4, w = 108) => p(box(x, 79, w, 26, 5), 'paper-shade') + p(box(x, 79, w, 22.6, 5), 'eye-white') + p(box(x + 9, 86, w - 46, 2.6, 1.3) + box(x + 9, 92, w - 62, 2.6, 1.3), 'hair-4');

  /* 足場と相手。出会いの段階から、淡い姿で描く（持ち物の数には入れない）。a＝差し色 */
  const PERCH = {
    card: (p) => card(p),
    steps: (p) => block(p, 2, 84, 96, 6, 14, 'hair-4') + block(p, 56, 78, 36, 5, 7, 'hair-4'),
    road: (p) => block(p, 0, 84, 100, 7, 11, 'paper', 5) + p(oval(16, 88, 5, 1.4) + oval(74, 88.6, 7, 1.5), 'paper-shade'),
    quay: (p) => p(box(-2, 94, 104, 10, 5), 'blue-base') + p('M2 97q5 -3 10 0t10 0t10 0t10 0t10 0t10 0t10 0t10 0t10 0v1.8q-5 3 -10 0t-10 0t-10 0t-10 0t-10 0t-10 0t-10 0t-10 0t-10 0Z', 'blue-light') + [18, 72].map((x) => p(box(x, 80, 8, 20, 2), 'wood-shade')).join('') + block(p, 6, 75, 88, 5, 5, 'wood'),
    sheep: (p) => block(p, -2, 85, 104, 6, 9, 'hair-4', 5) + p([[7, 90], [33, 90], [13, 91], [27, 91]].map(([x, y]) => bar(x, 80, x, y, 4)), 'ink')
      + p([[6, 75, 8], [13, 68, 9], [23, 65, 9.6], [33, 68, 9], [38, 76, 8], [30, 82, 9], [18, 83, 10], [8, 81, 7.6]].map(([x, y, r]) => oval(x, y, r, r)), 'hair-4') + p([[7, 72, 7], [14, 66, 8], [23, 63.4, 8.4], [32, 67, 7.6], [22, 75, 11], [12, 76, 8]].map(([x, y, r]) => oval(x, y, r, r)), 'eye-white')
      + p(oval(1, 73, 6.4, 8), 'hair-3') + p(oval(0.4, 72.2, 5.6, 7), 'hair-4') + p(oval(-1.6, 71.4, 1.1, 1.7) + oval(3, 71.4, 1.1, 1.7), 'ink') + p('M5.6 67.6Q11 66 12 70Q8.6 72.6 6 70.4Z', 'hair-3'),
    post: (p) => block(p, -4, 85, 108, 6, 10, 'paper', 5) + p(box(87, 0, 7, 88, 2), 'wood-shade') + p(box(87, 0, 4.6, 88, 2), 'wood'),
    desk: (p) => block(p, -4, 80, 108, 6, 8, 'wood', 3) + p(box(6, 92, 8, 12, 2) + box(86, 92, 8, 12, 2), 'wood-shade'),
    rock: (p) => p('M-2 100Q-2 86 12 84H88Q102 86 102 100Q102 104 96 104H4Q-2 104 -2 100Z', 'paper-shade') + p('M2 90Q4 84 14 84H86Q96 84 98 90Q84 94 50 93Q16 94 2 90Z', 'paper'),
    five: (p, a) => [['blue-base', 24, 52], ['paper', 20, 56], ['hair-3', 23, 55], ['blue-base', 18, 60], ['hair-4', 21, 58]].map(([c, x, w], i) => tome(p, x, 77 + i * 5.6, w, 5.8, c)).join(''),
    lectern: (p) => block(p, -4, 86, 108, 6, 10, 'hair-4', 5) + p(box(84, 72, 6.4, 19), 'wood-shade') + p(box(84, 72, 4, 19), 'wood') + p(box(73, 89, 28, 4.4, 2), 'wood-shade') + p('M66 72H105V79H66Z', 'wood-shade') + p('M65 70.4H105V75.4H65Z', 'wood'),
    books: (p) => tome(p, -4, 92, 40, 6, 'hair-4') + [['hair-3', 16, 66], ['blue-base', 10, 76], ['paper', 14, 70], ['blue-base', 8, 80]].map(([c, x, w], i) => tome(p, x, 77 + i * 6.8, w, 7, c)).join(''),
    wall: (p) => p(box(-2, 80, 104, 24, 2), 'sand-deep') + p([-2, 80].map((x) => box(x, 69, 22, 14, 1.6)).join(''), 'sand-deep') + p([-2, 80].map((x) => box(x, 69, 19, 12, 1.4)).join('') + box(-2, 77, 104, 5, 1.4), 'sand-base')
      + p([[2, 85, 20], [26, 85, 24], [54, 85, 20], [78, 85, 20], [-1, 93, 14], [16, 93, 24], [44, 93, 22], [70, 93, 26]].map(([x, y, w]) => box(x, y, w, 6, 1)).join(''), 'sand-base'),
  };
  /* 持ち物（大きい形）。10% から。手は後から上に重ねる */
  const HOLDING = {
    letter: (p, a) => g('translate(20 66) rotate(-5)', spread(p, 62, 14, ruled(p, 8, 46, [3.4, 7.2]))) + p('M50 78.4l6 -.6l1 11l-3.4 -2.4l-2.8 3Z', a.shade) + p('M50 78.4l3.6 -.3l.8 9.6l-3.6 2.9Z', a.accent, a.depth),
    boxes: (p, a) => block(p, 38, 66, 17, 4, 13, 'hair-3') + p(box(36.6, 64, 19.8, 4.6, 1.4), 'hair-4') + block(p, 58, 64, 20, 4, 15, 'paper') + p(box(56.4, 61, 23.2, 6, 1.6), a.shade) + p(box(56.4, 61, 23.2, 4, 1.6) + box(65.6, 67, 4.6, 7, 1), a.accent, a.depth),
    staff: (p, a) => p(bar(93, 90, 99, 32, 4.4), 'wood-shade') + p(bar(92.4, 90, 98.4, 32, 2.8), 'wood') + p(oval(99, 30, 5, 5), 'wood-shade') + p(oval(98.2, 29.2, 4, 4), 'wood') + p('M94.6 42L101 42.7L100.4 48L94 47.3Z', a.accent, a.depth),
    cane: (p, a) => p(bar(58, 70, 58, 100, 4.6), 'wood-shade') + p(bar(57.4, 70, 57.4, 100, 2.8), 'wood') + p(box(47, 67, 22, 6, 3), 'wood-shade') + p(box(47, 67, 21, 4, 2), 'wood') + p(box(55.6, 84, 4.8, 5), a.accent, a.depth),
    crook: (p, a) => p(bar(90, 90, 93, 34, 4.4), 'wood-shade') + p(bar(89.4, 90, 92.4, 34, 2.8), 'wood') + p('M90.8 36C87 16 108 14 107.6 29Q107 35 101.6 35Q99 34.4 99.6 31.4Q103 31 102.8 27.6C102 21 94 23 95.2 36Z', 'wood') + p('M89.6 44L95 44.3L94.7 50L89.3 49.7Z', a.accent, a.depth),
    sermon: (p, a) => p('M58 77H92V98Q86 102 80 98T68 98T58 98Z', 'paper-shade') + p('M58 77H89V95.6Q84 99 79 95.6T67 95.6T58 95.6Z', 'paper') + ruled(p, 63, 20, [86, 90]) + p(box(63, 80, 9, 3.6), a.accent, a.depth),
    boards: (p, a) => p('M68 -8H102V5H68L61 -1.5Z', a.shade) + p('M68 -8H102V2.8H68L61 -1.5Z', a.accent, a.depth) + p('M76 8H102L109 14.4L102 21H76Z', 'paper-shade') + p('M76 8H102L108 13.4L102 18.8H76Z', 'paper'),
    sealed: (p, a) => g('rotate(-6 50 72)', p(box(31, 62, 38, 20, 2.4), 'paper-shade') + p(box(31, 62, 38, 17.6, 2.4), 'paper') + p('M32 62H68L50 74.4Z', 'hair-3') + p('M33 62H67L50 72.4Z', 'hair-4') + p(oval(50, 73, 4.8, 4.6), a.shade) + p(oval(49.5, 72.4, 4, 3.8), a.accent, a.depth)),
    quill: (p, a) => p('M20 79L78 77L84 87L14 88Z', 'paper-shade') + p('M20 79L78 77L82 85L16 86Z', 'paper') + p('M27 80.6L58 79.6L58.4 81.2L26.4 82.2ZM25.4 83.2L50 82.6L50.2 84.2L24.8 84.8Z', 'hair-3')
      + p('M72 79Q70 52 98 34Q104 58 78 72L74 81Z', a.shade) + p('M72 79Q71 54 97 36.6Q98 56 76.6 70L73.6 80Z', a.accent, a.depth) + p('M71.6 80L76 66Q82 54 92 45Q83 58 78.4 68L73.6 80.6Z', 'paper') + p('M70 84.6L71.2 78L74.4 79Z', 'ink'),
    scroll: (p, a) => g('translate(78 50) rotate(6)', p(box(0, 0, 25, 40), 'paper') + p(box(21.4, 0, 3.6, 40) + box(0, 0, 25, 3), 'paper-shade') + ruled(p, 4.6, 14, [8, 12.4, 27, 31.4]) + p(box(4.6, 18, 14, 4.4, 1), a.accent, a.depth) + [-3, 38].map((y) => p(box(-3, y, 31, 6, 3), 'wood-shade') + p(box(-3, y, 30, 3.8, 1.9), 'wood')).join('')),
    thread: (p, a) => p('M66 77H70.4V105H66Z', a.shade) + p('M66 77H69V105H66ZM66 78Q66 68 78 68T92 58L94 60Q90 71.4 79 71.4T69 80Z', a.accent, a.depth),
    lamp: (p, a) => g('translate(9.4 1.4)', p('M91.6 57.6Q85.6 50 92.4 40.4Q99 50.4 95 57.6Z', 'hair-3') + p('M92.2 57.4Q89.8 52.4 92.8 48Q95.8 53 94.2 57.4Z', 'paper')) + g('translate(0 1.4)', p('M67 62A5.4 5.4 0 1 1 73 68Q69 68 67 62ZM70 62.4A2.4 2.4 0 1 0 72.4 60Q70 60.4 70 62.4ZM71 60.4H94Q99 60 100.4 56.4H106Q106.6 68 93 71H78Q71 68 71 60.4Z', a.shade) + p('M71 60.4H94Q99 60 100.4 56.4H106Q104 64 92 66.4H76Q72 64.6 71 60.4Z', a.accent, a.depth)),
    hexapla: (p, a) => g('translate(24 68) rotate(3)', spread(p, 56, 17, p([0, 2, 4].map((i) => box(6 + i * 7.6, 3, 4.6, 10.4)).join(''), a.accent, a.depth) + p([1, 3, 5].map((i) => box(6 + i * 7.6, 3, 4.6, 10.4)).join(''), 'hair-3'))),
    history: (p, a) => g('translate(31 71) rotate(-3)', spread(p, 39, 15, ruled(p, 7, 25, [3.2, 6.8]) + p(box(7, 10.4, 8, 3), a.accent, a.depth))),
  };
  /* ポーズ。lean 体の傾き／tilt 頭の傾き（体に足す）／at ずらす量／legs 脚／left・right 手の位置／perch 足場・相手／hold 持ち物／front 足場が体の手前に来る */
  const POSE = {
    offer: { lean: 5, tilt: -8, at: [0, -2], legs: 'step', left: [19, 74], right: [83, 68], perch: 'steps', hold: 'letter' },          /* 書簡を両手で広げて差し出す */
    hug: { lean: 11, tilt: 3, at: [-8, 3], legs: 'stand', left: [38, 75], right: [80, 73], perch: 'card', hold: 'boxes', front: true },  /* 小箱を抱えて、カードの縁から身を乗り出す */
    walk: { lean: 7, tilt: -3, at: [-3, -1], legs: 'walk', left: [19, 70], right: [95.4, 66], perch: 'road', hold: 'staff' },             /* 杖をついて歩く */
    quay: { lean: -3, tilt: 5, at: [0, -1], legs: 'sit', left: [54, 68], right: [60, 66.4], perch: 'quay', hold: 'cane' },              /* 杖に両手を重ね、港の縁に座る */
    sheep: { lean: -7, tilt: -4, at: [8, 0], legs: 'step', left: [31, 69], right: [91, 65], perch: 'sheep', hold: 'crook', over: true }, /* 羊に寄り添う */
    peek: { lean: 12, tilt: 5, at: [-8, 5], legs: 'stand', left: [22, 79], right: [79, 79], perch: 'card', hold: 'sermon', front: true }, /* 開いた説教の巻物が、身を乗り出すように丸まる */
    lean: { lean: 13, tilt: -4, at: [-14, 1], legs: 'cross', left: [24, 73], right: [89, 63], perch: 'post', hold: 'boards' },           /* 二つの道の標識に寄りかかる */
    embrace: { lean: -5, tilt: 9, at: [0, -1], legs: 'sit', left: [33, 74], right: [68, 71], perch: 'card', hold: 'sealed' },           /* 封をした書簡を抱えて座る */
    write: { lean: 6, tilt: 3, at: [-3, 1], legs: 'stand', left: [24, 81], right: [75, 73], perch: 'desk', hold: 'quill', front: true },   /* 羽根ペンで巻物に書き留める */
    point: { lean: 6, tilt: -10, at: [-7, -1], legs: 'step', left: [80, 72], right: [92, 52], perch: 'rock', hold: 'scroll' },            /* 巻物を広げ、行を指差す */
    thread: { lean: -4, tilt: 7, at: [0, -1], legs: 'sit', left: [23, 77], right: [93, 58], perch: 'five', hold: 'thread' },             /* 五巻の書物の山に座り、つなぐ糸を引く */
    lectern: { lean: 10, tilt: 2, at: [-15, 1], legs: 'cross', left: [20, 72], right: [70, 70], perch: 'lectern', hold: 'lamp' },         /* 書見台に寄りかかり、ランプに身を寄せる */
    pile: { lean: 5, tilt: 4, at: [0, -1], legs: 'sit', left: [22, 77], right: [81, 80], perch: 'books', hold: 'hexapla' },              /* 書物の山の縁に座り、六欄の巻物を広げる */
    wall: { lean: 3, tilt: -7, at: [0, -1], legs: 'sit', left: [30, 80], right: [71, 77], perch: 'wall', hold: 'history' },              /* 城壁の縁に座り、歴史の巻物を膝に置く */
  };
  const LEGS = { stand: [[45, 75, 45, 82.4], [55, 75, 55, 82.4]], walk: [[45, 74, 37, 81], [54, 74, 62, 81.6]], step: [[45, 75, 44, 82.4], [55, 74, 60, 78]], cross: [[45, 75, 50, 82.4], [55, 75, 46, 82.4]], sit: [[44, 77, 40, 84.4], [56, 77, 60, 84.4]] };
  const turn = ([x, y], deg, [cx, cy], [dx, dy]) => { const t = deg * Math.PI / 180, u = x - cx, v = y - cy; return [n2(cx + u * Math.cos(t) - v * Math.sin(t) + dx), n2(cy + u * Math.sin(t) + v * Math.cos(t) + dy)]; };
  /* ゆるく曲がった棒（両端は丸い）。(mx, my) は一番曲がる点 */
  const bow = (x1, y1, mx, my, x2, y2, w = 3.6) => {
    const r = w / 2, cx = 2 * mx - (x1 + x2) / 2, cy = 2 * my - (y1 + y2) / 2, nrm = (dx, dy) => { const l = Math.hypot(dx, dy); return [-dy / l * r, dx / l * r]; };
    const [ax, ay] = nrm(cx - x1, cy - y1), [bx, by] = nrm(x2 - x1, y2 - y1), [ex, ey] = nrm(x2 - cx, y2 - cy);
    return `M${n2(x1 + ax)} ${n2(y1 + ay)}Q${n2(cx + bx)} ${n2(cy + by)} ${n2(x2 + ex)} ${n2(y2 + ey)}A${r} ${r} 0 0 0 ${n2(x2 - ex)} ${n2(y2 - ey)}Q${n2(cx - bx)} ${n2(cy - by)} ${n2(x1 - ax)} ${n2(y1 - ay)}A${r} ${r} 0 0 0 ${n2(x1 + ax)} ${n2(y1 + ay)}Z`;
  };
  /* 肘で曲がる腕と、小さな丸い手。太さは小さい形と同じ */
  function reach(p, c, from, to, side, name) {
    const [x1, y1] = from, [x2, y2] = to, l = Math.hypot(x2 - x1, y2 - y1), k = Math.min(5, l * 0.2) * side, mx = n2((x1 + x2) / 2 - (y2 - y1) / l * k), my = n2((y1 + y2) / 2 + (x2 - x1) / l * k), s = sleeve(c), h = limb(c);
    return p(bow(x1, y1, mx, my, x2, y2), s, 1, undefined, 'arm') + p(oval(x2, y2, 4, 3.8), shadeOf(h) || h, 1, undefined, name) + (shadeOf(h) ? p(oval(n2(x2 - 0.5), n2(y2 - 0.5), 3.3, 3.1), h) : '');
  }
  function posed(c, stage) {
    const p = stage > 1 ? vivid : pale, q = POSE[c.pose], a = { accent: c.accent, shade: shadeOf(c.accent) || c.accent, depth: ACCENT[stage] }, B = BODY[c.body], book = c.body !== 'head', hip = [50, 77];
    const long = !book && /pointed|flowing|square|wavy|full/.test(c.beard), sy = long ? 68.4 : 64;
    const legs = LEGS[q.legs].map(([x1, y1, x2, y2]) => { const [u, v] = [n2(x1 + q.at[0]), n2(x2 + q.at[0])]; return p(bar(u, y1, v, y2), limb(c), 1, undefined, 'leg') + p(oval(n2(v + (q.legs === 'walk' ? 1.4 : 0)), n2(y2 + 0.9), 4.6, 2), shadeOf(limb(c)) || limb(c), 1, undefined, 'foot'); }).join('');
    const torso = thick(p, TORSO, c.cloth, 1, [40, 58], 0.95, 'body') + p('M39 61Q50 71 61 61L63 66.6Q50 75.6 37 66.6Z', shadeOf(c.cloth) || c.cloth, 1, null)   /* 頭が体に落とす影 */
      + thick(p, COSTUME[c.costume], c.accent, 1, [42, 57], 0.95) + (stage >= 3 ? c.detail.map((k) => p(DETAIL[k](c), k === 'belt' ? 'wood' : 'paper')).join('') : '');
    /* 頭：下と右に陰影の面。髪・髭・巻き軸も同じ考え方 */
    const headShape = book ? thick(p, B.shape, c.skin, 1, [26, 12], 0.955, 'head') : p(B.shape, shadeOf(c.skin), 1, undefined, 'head') + p(oval(48.6, 31.2, 32.8, 25.4), c.skin);
    const mane = book ? tops(p, c, a) : thick(p, TOP[c.top], c.hair, 1, [22, 8], 0.965) + (c.top === 'band' ? p('M20.6 14.6Q50 22 79.4 14.6L81.6 19Q50 27 18.4 19Z', a.accent, a.depth) : '') + (BEARD[c.beard] ? thick(p, BEARD[c.beard], c.hair, 1, [42, 42], 0.955) : '');
    const head = g(`rotate(${q.tilt} 50 60)`, headShape + mane + eyes(stage > 1 ? vivid : brush(1), c, book));
    const upper = g(`translate(${q.at.join(' ')}) rotate(${q.lean} ${hip.join(' ')})`, torso + head);
    const perch = `<g data-part="perch">${PERCH[q.perch](p, a)}</g>`, hold = stage > 1 ? `<g data-part="hold">${HOLDING[q.hold](p, a)}</g>` : '';
    const arms = reach(p, c, turn([40, sy], q.lean, hip, q.at), q.left, 1, 'hand') + reach(p, c, turn([60, sy], q.lean, hip, q.at), q.right, -1, 'hand');
    const touch = p(oval(n2(50 + q.at[0]), q.legs === 'sit' ? 79 : 85.6, q.legs === 'sit' ? 17 : 15, 2.2), 'shadow', q.legs === 'sit' ? 0.7 : 1, ['shadow', 1]);   /* 足場に落ちる影 */
    return p(oval(50, 102.4, 46, 3.2), 'shadow', 0.7, ['shadow', 0.6]) + (q.front ? legs + upper + perch : perch + touch + legs + upper) + hold + arms;
  }
  /* 書物の頭の飾り（軸・折り返し・封）に陰影を足す */
  function tops(p, c, a) {
    const flat = (d, color, o, first, part) => p(d, color, o, first, part), base = BODY[c.body].top(flat, c.hair, a), s = shadeOf(c.hair);
    const under = c.body === 'scroll' ? box(17, 11.4, 66, 3.6, 1.8) + box(17, 57, 66, 3.6, 1.8) : c.body === 'open' ? box(21.6, 8, 3.4, 50, 1.7) + box(81.6, 8, 3.4, 50, 1.7) : '';
    const cast = c.body === 'scroll' ? p('M22 15H78L77.8 19Q50 21 22.2 19Z', 'paper-shade') : c.body === 'open' ? p('M25 46Q50 50 75 46V54.2Q50 57.6 25 54.2Z', 'paper-shade') + p('M25 44.6Q50 48.6 75 44.6V48.4Q50 52 25 48.4Z', 'paper') : p('M16 12L46 26.4Q50 28 54 26.4L84 12V15L54 29.4Q50 31 46 29.4L16 15Z', 'paper-shade');
    return cast + base + (s && under ? p(under, s) : '');
  }
  const behindAt = (inner) => g('translate(-4 -5) scale(1.08)', inner);
  function scene(name, stage) {
    if (!ok(name, stage)) return '';
    const c = CAST[name];
    const bg = ['ground', 'land', 'books', 'rim'].filter((k) => stage >= LAYERS.find((l) => l.name === k).from).map((k) => `<g class="pf-${k}">${layer(k, c, stage)}</g>`).join('');
    const extra = stage === 5 && c.extra && SECOND[c.extra] ? `<g class="pf-extra">${SECOND[c.extra](vivid, { accent: c.accent, shade: shadeOf(c.accent), depth: 1 })}</g>` : '';
    const body = `<g class="pf-pose" data-pose="${c.pose}">${posed(c, stage)}</g>`;
    return svg('pl-scene-pic', '-10 -14 120 120', path(box(-6, 0, 112, 98, 20), 'bg-cream', 1) + behindAt(bg) + (stage === 1 ? `<g transform="translate(5 9.4) scale(.9)" opacity="0.8">${body}</g>` : body) + extra, name).replace('<svg ', `<svg data-stage="${stage}" `);
  }
  const SECOND = {   /* 100% で足す2つ目。羊と書見台は、大きい形では足場・相手として初めからある */
    letters: (p, a) => p(box(4, 72, 25, 7.4, 1.4) + box(5, 78, 23, 7.4, 1.4), 'paper-shade') + p(box(4, 72, 25, 5.6, 1.4) + box(5, 78, 23, 5.8, 1.4), 'paper') + p(box(14, 72, 4.6, 13.4), a.shade) + p(box(14, 72, 3, 13.4), a.accent) + p(oval(19, 70, 4, 3.8), 'skin-2-shade') + p(oval(18.5, 69.5, 3.3, 3.1), 'skin-2'),
    inkpot: (p) => p('M-1 83H13V86H11.6Q14.6 92.4 10 92.4H2Q-2.6 92.4 .4 86H-1Z', 'ink') + p(box(-1, 82, 14, 2.2, 1.1), 'hair-1'),
  };

  /* ═════════ 文書の棚 ═════════
     出会った抜粋の数だけ背が立つ。母数の多い文書は背を細くし、棚板の長さに対する割合で埋まる。満ちた文書は色をはっきりさせる。next＝次に埋まる1冊分を淡く示す。
     色は親の color（レーンの差し色）と中立色だけ */
  const BOARD = 232, SPINE = 13, HEIGHTS = [20, 23, 18, 22, 24, 19, 21];
  function shelf(got, total, next) {
    const step = Math.min(SPINE, BOARD / total), w = n2(step > 5 ? step - 1.4 : step > 2 ? step - 0.5 : step), full = got === total;
    const spine = (i) => { const h = HEIGHTS[i % HEIGHTS.length]; return `M${n2(4 + i * step)} ${27 - h}h${w}v${h}h${-w}Z`; };
    const row = (cls, from, to, fill, op) => (to > from ? `<path class="${cls}" d="${Array.from({ length: to - from }, (_, i) => spine(from + i)).join('')}" fill="${fill}" opacity="${op}"/>` : '');
    const end = n2(4 + total * step - (step - w));
    return `<svg class="pl-shelf" viewBox="0 0 240 32" aria-hidden="true" focusable="false">`
      + row('is-rest', got, total, 'var(--g-line)', 0.7) + row('is-got', 0, got, 'currentColor', full ? 1 : n2(0.35 + 0.35 * Math.sqrt(got / total)))
      + (next && !full ? row('is-next', got, got + 1, 'currentColor', NEXT) : '')
      + `<path d="M2 27h${n2(end)}v${full ? 3 : 1.6}H2Z" fill="currentColor" opacity="${full ? 1 : 0.5}"/></svg>`;
  }

  const api = { character, scene, face, silhouette, shelf, cast: Object.keys(CAST), CAST, POSE, SHADE, GAZE, EYELID, LAYERS };
  root.PastelFigure = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
