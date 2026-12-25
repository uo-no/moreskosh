/*
 * pastel-figure.js — PasteL の証人（著者・文書）のキャラと、文書の棚の絵（キュー #851・#852）。window.PastelFigure を公開する。SVG の文字列を返すだけで、DOM と通信は持たない。
 *
 * 直すときは、まず下の CAST を見る。著者ごとに決めることは CAST の1行だけで、形の部品（髪・髭・衣・持ち物・土地）はその下の表から名前で選ぶ。
 * 段階（1〜5）・割合・「次が近い」は pastel-collection.js が決める。ここは形にするだけで、数字も言葉も出さない。
 *
 * 決めごと（docs/development/pastel-page.md §5-8）
 *   - 肖像ではない。髪・髭・肌・視線・目の開き方は見分けの手がかりで、史実や性格の説明ではない。光輪と、殉教を飾る小道具は描かない。
 *   - 書いた人の分からない文書（body: scroll・open）は、人でなく巻物のキャラにする。1本の巻物が頭と胴を兼ね、骨格の比率・目・口・手足は人と同じ。
 *     上下の軸は断面の丸を紙の外に見せ、顔（目・口・頬）には重ねない。顔の下に紙の余白を残し、下の軸は胴の下端に置く。
 *   - 画布は 100×100、足元は y=85、高さは 頭：胴：脚＝7：2：1、頭の幅は70。腕と脚は太さ3.6の棒。線・グラデーションは使わず、色面だけで描く。
 *   - 形は2つ。小さい形（character・face・silhouette）は棚・顔の列・32px 用で、単純な骨格のまま見分けやすさを優先する。大きい形（scene）は場面カード・声・一覧用で、
 *     ポーズを取り、足場や持ち物と重なる。陰影は、基調色と、対応する陰影の色の面（SHADE）の2段階まで。ポーズは持ち物と土地に結びつく動きだけにし、性格を足さない。
 *   - 案内役の「おしゃべりロバ」（キュー #861、試作）は CAST に入れない別枠で、段階も持たない。決めることは DONKEY と DONKEY_POSE にあり、骨格・目・腕・陰影は証人と同じ部品を使う。
 *   - 色は css/tokens.css の --pastel-fig-* だけ（小さい形は、陰影とクリームを除いた29色）。髪（巻物は手と足）・衣・差し色の組み合わせは、ほかと重ねない。砂色はヨセフスだけ。
 */
(function (root) {
  'use strict';

  /* ═════════ 著者ごとの定義。鍵は索引の author_ja ═════════
     body 体の形（head 人／scroll 巻物／open 大きく開いた巻物）／skin 肌（巻物は紙）／hair 髪の色（巻物は手と足）／cloth 衣の主色（巻物は袖）／accent 差し色／top 髪型／beard 髭／costume 衣／detail 衣の細部（2つまで）
     band 巻物だけ：tie 紐で結ぶ／cross 十字の紐と封印
     item 持ち物／extra 100% で足す2つ目（無くてよい）／land 土地／pose 大きい形のポーズ（下の POSE）／gaze 視線（front・side・down）／eyelid 目の開き方（open・half）／cheek 頬の濃さ */
  const CAST = {
    'ローマのクレメンス': { body: 'head', skin: 'skin-2', hair: 'hair-4', cloth: 'blue-deep', accent: 'accent-ochre', top: 'crop', beard: 'short', costume: 'toga', detail: ['fold', 'hem'], item: 'roll', land: 'columns', pose: 'offer', gaze: 'front', eyelid: 'open', cheek: 0.7 },
    'バルナバ（帰属）': { body: 'scroll', skin: 'paper', hair: 'hair-3', cloth: 'blue-light', accent: 'accent-taupe', band: 'tie', item: 'boxes', land: 'plain', pose: 'hug', gaze: 'side', eyelid: 'open', cheek: 0.55 },
    'アンティオキアのイグナティオス': { body: 'head', skin: 'skin-2', hair: 'hair-2', cloth: 'blue-light', accent: 'accent-rose', top: 'long', beard: 'pointed', costume: 'cape', detail: ['clasp', 'hem'], item: 'staff', extra: 'letters', land: 'river', pose: 'walk', gaze: 'side', eyelid: 'open', cheek: 0.6 },
    'スミルナのポリュカルポス': { body: 'head', skin: 'skin-2', hair: 'hair-4', cloth: 'blue-base', accent: 'accent-teal', top: 'bald', beard: 'flowing', costume: 'robe', detail: ['hem'], item: 'cane', land: 'harbor', pose: 'quay', gaze: 'front', eyelid: 'half', cheek: 0.85 },
    'ヘルマス': { body: 'head', skin: 'skin-3', hair: 'hair-1', cloth: 'blue-light', accent: 'accent-sage', top: 'curls', beard: 'none', costume: 'robe', detail: ['belt', 'hem'], item: 'crook', extra: 'sheep', land: 'field', pose: 'sheep', gaze: 'side', eyelid: 'open', cheek: 0.6 },
    'クレメンス第二（匿名）': { body: 'open', skin: 'paper', hair: 'hair-2', cloth: 'blue-base', accent: 'accent-rose', band: 'tie', item: 'lines', land: 'plain', pose: 'peek', gaze: 'down', eyelid: 'open', cheek: 0.6 },
    'ディダケー（匿名）': { body: 'scroll', skin: 'paper', hair: 'hair-1', cloth: 'blue-base', accent: 'accent-sage', band: 'tie', item: 'arrows', land: 'fork', pose: 'lean', gaze: 'side', eyelid: 'open', cheek: 0.6 },
    'ディオグネトスへの手紙（匿名）': { body: 'scroll', skin: 'paper', hair: 'hair-3', cloth: 'blue-deep', accent: 'accent-terracotta', band: 'cross', item: 'seal', land: 'plain', pose: 'embrace', gaze: 'front', eyelid: 'open', cheek: 0.6 },
    'ポリュカルポス殉教録（匿名）': { body: 'scroll', skin: 'paper', hair: 'hair-2', cloth: 'blue-deep', accent: 'accent-lavender', band: 'tie', item: 'quill', land: 'harbor', pose: 'write', gaze: 'down', eyelid: 'half', cheek: 0.5 },
    'ユスティノス': { body: 'head', skin: 'skin-2', hair: 'hair-1', cloth: 'blue-base', accent: 'accent-terracotta', top: 'swept', beard: 'round', costume: 'mantle', detail: ['fold', 'hem'], item: 'scroll', land: 'hills', pose: 'point', gaze: 'side', eyelid: 'open', cheek: 0.75 },
    'リヨンのイレナイオス': { body: 'head', skin: 'skin-1', hair: 'hair-2', cloth: 'blue-light', accent: 'accent-slate', top: 'bowl', beard: 'square', costume: 'panel', detail: ['clasp', 'hem'], item: 'volumes', land: 'river', pose: 'thread', gaze: 'front', eyelid: 'open', cheek: 0.75 },
    'アレクサンドリアのクレメンス': { body: 'head', skin: 'skin-2', hair: 'hair-3', cloth: 'blue-deep', accent: 'accent-taupe', top: 'waves', beard: 'wavy', costume: 'sash', detail: ['clasp', 'hem'], item: 'lamp', extra: 'lectern', land: 'lighthouse', pose: 'lectern', gaze: 'side', eyelid: 'half', cheek: 0.65 },
    'オリゲネス': { body: 'head', skin: 'skin-3', hair: 'hair-1', cloth: 'blue-deep', accent: 'accent-lavender', top: 'peak', beard: 'chin', costume: 'cape', detail: ['clasp', 'hem'], item: 'hexapla', extra: 'inkpot', land: 'sea', pose: 'pile', gaze: 'down', eyelid: 'open', cheek: 0.55 },
    'ヨセフス': { body: 'head', skin: 'skin-2', hair: 'hair-2', cloth: 'sand-base', accent: 'sand-deep', top: 'band', beard: 'full', costume: 'mantle', detail: ['fold', 'hem'], item: 'scroll', land: 'walls', pose: 'wall', gaze: 'front', eyelid: 'half', cheek: 0.65, tone: 'sand' },
  };

  /* ═════════ 共通の規則 ═════════ */
  const LAYERS = [   /* 奥から順。from＝出し始める段階 */
    { name: 'ground', from: 4 }, { name: 'water', from: 1 }, { name: 'land', from: 4 }, { name: 'books', from: 4 }, { name: 'rim', from: 5 }, { name: 'extra', from: 5 },
    { name: 'shadow', from: 1 }, { name: 'base', from: 1 }, { name: 'costume', from: 1 }, { name: 'detail', from: 3 },
    { name: 'face', from: 1 }, { name: 'item', from: 2 },
  ];
  const ACCENT = [0, 1, 0.84, 0.94, 0.97, 1];   /* 差し色の濃さ。40% で衣装の色がはっきりし、100% で一番はっきりする */
  const SIZE = [0, 0.7, 0.85, 1, 1, 1];         /* 体の大きさ（仕様H）。足元の線は動かさず、40% からは全員同じ大きさで頭の高さが揃う */
  const POSED = 3;                              /* ここから著者ごとのポーズ・足場になる。手前は静かな立ち姿 */
  const FIGURE = ['shadow', 'base', 'costume', 'detail', 'face', 'item'];   /* 大きさとポーズが変わる、姿のレイヤー。ほかは背景 */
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
  /* 肘で一度だけ曲がる腕。太さは一定で、両端と肘は丸い。(ex, ey) は肘 */
  const arm = (x1, y1, ex, ey, x2, y2, w = 3.6) => {
    const k = w / 2, nrm = (a, b, c, d) => { const l = Math.hypot(c - a, d - b) || 1; return [-(d - b) / l * k, (c - a) / l * k]; };
    const a = nrm(x1, y1, ex, ey), b = nrm(ex, ey, x2, y2), t = 1 + (a[0] * b[0] + a[1] * b[1]) / (k * k), m = [(a[0] + b[0]) / t, (a[1] + b[1]) / t], left = a[0] * b[1] - a[1] * b[0] > 0;
    const at = (x, y, v, q) => `${n2(x + v[0] * q)} ${n2(y + v[1] * q)}`;
    const go = left ? `L${at(ex, ey, m, 1)}` : `L${at(ex, ey, a, 1)}A${k} ${k} 0 0 0 ${at(ex, ey, b, 1)}`, back = left ? `L${at(ex, ey, b, -1)}A${k} ${k} 0 0 0 ${at(ex, ey, a, -1)}` : `L${at(ex, ey, m, -1)}`;
    return `M${at(x1, y1, a, 1)}${go}L${at(x2, y2, b, 1)}A${k} ${k} 0 0 0 ${at(x2, y2, b, -1)}${back}L${at(x1, y1, a, -1)}A${k} ${k} 0 0 0 ${at(x1, y1, a, 1)}Z`;
  };
  /* 左右を裏返す（大文字の M L C Q Z だけで書いた形に使う） */
  const flip = (d) => d.replace(/(-?[\d.]+)[ ,](-?[\d.]+)/g, (_, x, y) => `${n2(100 - x)} ${y}`);
  /* 頭の縁（髪と髭が乗る、頭より少し大きい楕円）：高さ y での左右の端 */
  const RX = 35.35, RY = 28.15, edge = (y) => RX * Math.sqrt(1 - ((y - 32.8) / RY) ** 2), L = (y) => n2(50 - edge(y)), R = (y) => n2(50 + edge(y));
  const cap = (y, inner) => `M${L(y)} ${y}A${RX} ${RY} 0 ${y > 32.8 ? 1 : 0} 1 ${R(y)} ${y}${inner}Z`;   /* 頭の上側。inner は右端から左端へ戻る内側の線 */
  const jaw = (y, inner) => `M${L(y)} ${y}A${RX} ${RY} 0 0 0 ${R(y)} ${y}${inner}Z`;                    /* 頭の下側 */

  const HEAD = oval(50, 32.8, 35, 27.8);

  /* ═════════ 巻物の体（書いた人の分からない文書） ═════════
     c.w＝紙の幅の半分、c.d＝上の軸が下がる量（figure が段階で決める）。d=0 のとき、上の軸 y=5–16.4、顔の面、余白、下の軸 y=66–77.4。頭にあたる面（〜60.6）と胴にあたる面（〜77.4）は、続きの1枚の紙
     o：{ small 小さい形（29色だけ・文字の行は描かない） } */
  const PAGE = { scroll: [31.6, 38], open: [34.6, 39.4] };   /* [ふだん, 100% で大きく開いたとき] */
  const DROP = [0, 12, 5, 0, 0, 0];                         /* 上の軸が下がる量：出会いは閉じかけ、10% は少し開き、40% で開ききる */
  const figure = (name, stage) => { const c = CAST[name]; return c.body === 'head' ? { ...c, w: 0, d: 0, set: stage === 2 ? 1.8 : 0 } : { ...c, w: PAGE[c.body][stage === 5 ? 1 : 0], d: DROP[stage] }; };
  function page(p, c, o = {}) {
    const { w, d } = c, a = 50 - w, b = 50 + w, shade = o.small ? ['hair-3', 0.5] : ['paper-shade', 1], pin = o.small ? 'hair-1' : 'wood-shade', pale = ['bg-circle', 1], dim = ['shadow', 1];
    const sheet = `M${a} ${15 + d}V${10 + d}a5 5 0 0 1 5 -5H${b - 5}a5 5 0 0 1 5 5V${15 + d}Q${b - 3} ${38 + d / 2} ${b} 60.6H${a}Q${a + 3} ${38 + d / 2} ${a} ${15 + d}Z`, low = `M${a} 60.5H${b}V72.4a5 5 0 0 1 -5 5H${a + 5}a5 5 0 0 1 -5 -5Z`;
    /* 軸：棒と、断面の同心円（木・巻いた紙・芯）。紙の外に出る */
    const rod = (y) => p(box(n2(Math.max(0, a - 14)), n2(y - 2.2), n2(Math.min(100, 2 * w + 28)), 4.4, 2.2), 'wood', 1, undefined, 'rod');
    const hole = o.small && d ? 4.2 : 5;   /* 縮めて見せる段階は、32px で軸の輪が消えないように太くする */
    const ends = (y) => [a - 3.6, b + 3.6].map((x) => p(oval(n2(x), y, 7, 7), 'wood', 1, undefined, 'roller') + p(oval(n2(x), y, hole, hole), 'paper', 1, pale) + p(oval(n2(x), y, 2.7, 2.7), pin)).join('');
    /* 紙の巻き：上半分が明るく、下が陰。軸のきわで紙が曲がる */
    const curl = (y) => p(box(a, y, 2 * w, 11.4, 5), 'paper', 1, pale) + p(`M${a} ${y + 6.8}H${b}a5 4.6 0 0 1 -5 4.6H${a + 5}a5 4.6 0 0 1 -5 -4.6Z`, shade[0], shade[1], dim);
    return rod(10.7 + d) + rod(71.7) + p(sheet, 'paper', 1, pale, 'head') + p(low, 'paper', 1, pale, 'body') + (o.small ? '' : p(`M${b - 5} ${15 + d}H${b}Q${b - 3} 38 ${b} 60.6V66H${b - 4}Q${b - 7.4} 38 ${b - 5} ${15 + d}Z`, 'paper-shade', 1, dim))
      + curl(5 + d) + curl(66) + p(box(a + 1, 64, 2 * w - 2, 2.2), shade[0], shade[1] * 0.7, dim) + ends(10.7 + d) + ends(71.7) + (o.small ? '' : rows(p, c));
  }
  /* 文字の行：読めない短い横線だけ。大きく開いた巻物は、段の左右にも並び、行が一番多い */
  const rows = (p, c) => {
    const top = c.body === 'open' ? [18.6, 22] : [18.8, 22.2], low = (c.body === 'open' ? [[53.4, 46], [56.8, 42], [60.2, 30]] : [[54.4, 44], [58, 30]]).slice(c.d ? 1 : 0), L = 50 - c.w + 2, R = 50 + c.w - 10;
    const main = [[27, top[0] + c.d, 46], [27, top[1] + c.d, 36]].concat(low.map(([y, w]) => [27, y, w]));
    const side = c.body === 'open' ? [18.6, 22, 25.4, 28.8, 32.2, 35.6, 39, 53.4, 56.8, 60.2].filter((y) => y > 50 || y + c.d < 42).flatMap((y, i) => { const v = y < 50 ? y + c.d : y; return [[L, v, i % 3 === 2 ? 6 : 8.4], [R, v, i % 3 === 1 ? 5 : 8]]; }) : [];
    return p(main.concat(side).map(([x, y, w]) => box(n2(x), n2(y), w, 1.5, 0.7)).join(''), 'ink', 0.3, ['encounter', 0.8], 'row');
  };
  /* 紐（結ぶ・十字）。差し色 */
  const BAND = {
    tie: (p, a, big, c) => p(box(45, 65.2, 10, 13, 1.4), a.accent, a.depth, ['encounter', 0.6]) + (big ? p(box(45, 73, 10, 5.2, 1.4), a.shade, 1, ['shadow', 1]) : ''),
    /* 閉じかけの出会いでは、横の紐が口にかかるので縦だけにする */
    cross: (p, a, big, c) => p(box(47.8, 57, 4.4, 21, 0.8) + box(47.8, 4.4 + c.d, 4.4, 12.4, 0.8), a.accent, a.depth, ['encounter', 0.6]) + p([box(n2(51.6 - c.w), 58, n2(c.w - 3.8), 4.4), box(52.2, 58, n2(c.w - 3.8), 4.4)].join(''), a.accent, a.depth, null) + (big ? p(box(47.8, 73, 4.4, 5) + box(47.8, 11.8 + c.d, 4.4, 5), a.shade, 1, ['shadow', 1]) : ''),
  };
  /* 40% からの細部：紐の端と、軸の先の飾り */
  const trim = (p, c, a) => (c.band === 'tie' ? p('M46 77.6L42.6 85.4L46.6 84L49.4 77.6ZM50.6 77.6L53.4 84L57.4 85.4L54 77.6Z', a.accent, a.depth) : p(oval(43.6, 80, 2.6, 2.2) + oval(56.4, 80, 2.6, 2.2), a.accent, a.depth))
    + p([10.7 + c.d, 71.7].flatMap((y) => [Math.max(1.6, 50 - c.w - 12.6), Math.min(98.4, 50 + c.w + 12.6)].map((x) => oval(n2(x), y, 1.6, 2.9))).join(''), 'hair-3');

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
    pointed: 'M19 46.4Q24 57 37 60.6Q45 62.4 50 67Q55 62.4 63 60.6Q76 57 81 46.4Q76.4 51.6 69 51.2Q59 53 50 50.6Q41 53 31 51.2Q23.6 51.6 19 46.4Z',
    flowing: 'M17.6 43Q22 55 34 59.4Q39 63 44.6 64.2Q47.6 65 50 67.6Q52.4 65 55.4 64.2Q61 63 66 59.4Q78 55 82.4 43Q77 50 68 50.6Q59 53 50 49.8Q41 53 32 50.6Q23 50 17.6 43Z',
    square: 'M17.6 44Q20 55 30 59.4Q31.4 64.4 38 64.4H62Q68.6 64.4 70 59.4Q80 55 82.4 44Q78 51.2 69 51Q59 53 50 50.8Q41 53 31 51Q22 51.2 17.6 44Z',
    wavy: 'M18.6 46Q21 54 28.4 56.2Q30.6 62.4 37.4 61.4Q41.4 66.4 46 63.4Q50 67.4 54 63.4Q58.6 66.4 62.6 61.4Q69.4 62.4 71.6 56.2Q79 54 81.4 46Q77 51.4 69 51.2Q59.6 53.4 50 50.8Q40.4 53.4 31 51.2Q23 51.4 18.6 46Z',
    chin: 'M37 52.4Q43 53.4 50 50.8Q57 53.4 63 52.4Q63.4 58.6 57 61.6Q53 63.4 50 65.6Q47 63.4 43 61.6Q36.6 58.6 37 52.4Z',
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
  };
  const DETAIL = {
    fold: (c) => (c.costume === 'toga' ? flip(FOLD) : FOLD),
    hem: () => 'M35.7 73.2Q50 75.6 64.3 73.2L64.5 74Q65 76.5 62 76.8Q50 78 38 76.8Q35 76.5 35.5 74Z',
    clasp: () => oval(50, 64.6, 2.7, 2.5),
    belt: () => 'M37 67.4Q50 69.8 63 67.4L63.6 70Q50 72.4 36.4 70Z',
  };

  /* ═════════ 持ち物。hold＝持つ手の位置（省けば HOLD）。draw(p, 段階, a) ═════════ */
  const HOLD = [76, 68];
  const lines = (x, ys) => ys.map(([y, w]) => box(x, y, w, 2)).join('');
  const ITEM = {
    /* 巻物：閉じたものを持ち、ポーズを取る 40% から広げる */
    scroll: { draw: (p, stage, a) => {
      const sheet = (y, h) => p(box(74.4, y, 15, h), 'hair-3') + p(box(75.6, y, 12.6, h), 'paper');   /* 白い面の上でも紙の形が見えるように、一回り大きい面を敷く */
      const rods = (y, z) => p(box(71, y, 21.8, 4.8, 2.4) + box(71, z, 21.8, 4.8, 2.4), 'wood');
      return stage >= POSED ? sheet(54, 26) + p(lines(78.4, [[59, 7.4], [72.4, 7.4], [76, 4.4]]), 'hair-3') + rods(51, 79)
        : sheet(56, 20) + p(box(74.4, 63.4, 15, 6), 'paper') + p(box(74.4, 63.4, 15, 6), a.accent, a.depth) + rods(53, 74);
    } },
    /* 書簡：横にして紐で結んだ巻き */
    roll: { hold: [73, 70], draw: (p, stage, a) => (stage >= POSED ? p(box(67, 55.6, 29, 18), 'hair-3') + p(box(67, 56.6, 29, 16), 'paper') + p(lines(72, [[60, 17], [64, 17], [68, 9]]), 'hair-3') + p('M84 66.4h5v14l-2.5 -2.2l-2.5 2.2Z', a.accent, a.depth) + p(box(65, 53, 4.4, 23, 2.2) + box(93.6, 53, 4.4, 23, 2.2), 'wood') : p(box(68, 57, 28, 11, 5.5), 'hair-3') + p(box(69, 58, 26, 9, 4.5), 'paper') + p(oval(91.2, 62.5, 2.2, 3), 'hair-3') + p(box(79, 57, 5, 11) + 'M80 68h3l1.6 8.6l-3.1 -2l-3.1 2Z', a.accent, a.depth)) },
    /* 巻物の印は、両手か右手で、上下の軸の間に持つ（軸の断面を隠さない）。left は左手の側に持つもの */
    boxes: { draw: (p, stage, a) => p(box(1.6, 39, 12, 13, 1.4), 'shadow') + p(box(0.4, 36, 14.4, 4.6, 1.4), 'encounter') + p(box(86.4, 39, 12, 13, 1.4), a.accent, a.depth) + p(box(85.2, 36, 14.4, 4.6, 1.4), 'hair-1') },
    staff: { hold: [85.4, 67], draw: (p, stage, a) => p(bar(83.6, 85, 88, 39, 3.4), 'wood') + p(oval(88.2, 37, 3.8, 3.8), 'wood') + p('M85.2 45.6L89.6 46L89.2 50L84.8 49.6Z', a.accent, a.depth) },
    cane: { hold: [80, 63], draw: (p, stage, a) => p(bar(80, 60, 80, 85, 3.6), 'wood') + p(box(72, 56.4, 15.6, 5, 2.5), 'wood') + p(box(78.2, 70, 3.6, 4), a.accent, a.depth) },
    crook: { hold: [84.4, 67], draw: (p, stage, a) => p(bar(83, 85, 86, 41, 3.4), 'wood') + p('M84.3 42.4C82 29 97.4 27.6 97.2 38.6Q96.8 43 92.8 43Q91 42.6 91.4 40.6Q94 40.4 93.8 37.8C93.2 32.6 86.4 34 87.7 42.4Z', 'wood') + p('M84 47L87.4 47.2L87.1 51.4L83.7 51.2Z', a.accent, a.depth) },
    arrows: { draw: (p, stage, a) => p(box(6.8, 42, 2.8, 14, 1.2) + box(90.4, 42, 2.8, 14, 1.2), 'wood') + p('M15 32.6V44H7.4L0.4 38.3L7.4 32.6Z', a.accent, a.depth) + p('M85 32.6V44H92.6L99.6 38.3L92.6 32.6Z', a.accent, a.depth) },
    lines: { draw: (p, stage, a, c) => rows(p, c) },
    seal: { draw: (p, stage, a, c) => { const k = c.d ? 0.84 : 1; return p(oval(50, 60.4, 8.4 * k, 8 * k), a.accent, a.depth) + p(oval(50, 60.4, 5 * k, 4.7 * k), 'paper', 0.45); } },
    quill: { draw: (p, stage, a) => p('M91 60Q83 42 95.2 25Q102.6 40 94 57.6L92.8 62Z', a.accent, a.depth) + p('M91.4 61.4Q90.6 46 94.8 32Q96 46 93.4 61.4Z', 'paper') + p('M91 65L91.2 60L93.8 60.6Z', 'ink') },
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

  /* ═════════ 土地。80% から、背景いっぱいに場面として開く。目印は、体に隠れない左右の高い所に置く。t＝背景の色。地名の分からない文書は、場所を示さない ═════════ */
  const FIELD = box(3, 3, 94, 94, 24), FOOT = 'V73a24 24 0 0 1 -24 24H27a24 24 0 0 1 -24 -24Z';   /* 場面の形と、その下の縁 */
  const FLAT = `M3 60Q50 65 97 60${FOOT}`, NEAR = `M3 76Q50 70 97 76a24 24 0 0 1 -24 21H27a24 24 0 0 1 -24 -21Z`, WAVE = `M3 66Q28 59 50 68T97 65${FOOT}`;
  const HILLS = `M3 52Q14 20 32 44Q52 14 70 40Q84 12 97 44${FOOT}`;
  const RIPPLE = 'M8 80q5 -3 10 0t10 0t10 0t10 0t10 0t10 0t10 0t10 0v1.8q-5 3 -10 0t-10 0t-10 0t-10 0t-10 0t-10 0t-10 0t-10 0ZM22 90q5 -3 10 0t10 0t10 0t10 0t10 0v1.8q-5 3 -10 0t-10 0t-10 0t-10 0t-10 0Z';
  const both = (d) => d + flip(d);
  const ship = (p) => p('M77 51H97L92.6 58.6H81Z', 'wood') + p(box(86.6, 14, 1.8, 38), 'wood') + p('M85.6 17V48H74.6Q83 34 85.6 17ZM89.6 21Q95.6 34 96.4 48H89.6Z', 'paper');
  const LAND = {
    plain: (p, t) => p(FLAT, t.land) + p(NEAR, t.deep, 0.3),
    hills: (p, t) => p(HILLS, t.land) + p(WAVE, t.deep, 0.4),
    field: (p, t, c) => p(HILLS, t.land) + p(WAVE, c.accent, 0.45) + p(NEAR, c.accent, 0.35),
    columns: (p, t) => p(FLAT, t.land) + p(NEAR, t.deep, 0.3) + p(both('M5 16L16 16L16 64L5 64Z'), 'paper') + p(both('M7.8 18L9.4 18L9.4 62L7.8 62Z') + both('M11.8 18L13.4 18L13.4 62L11.8 62Z'), 'hair-3', 0.6) + p(both('M3 11L18 11L18 16.6L3 16.6Z') + both('M3 62L18 62L18 67L3 67Z'), 'hair-4'),
    sea: (p, t) => p(FLAT, t.deep, 0.6) + ship(p) + p(RIPPLE, t.land),
    harbor: (p, t) => p('M3 46Q16 34 30 48T64 50T97 42V66H3Z', t.land) + p(FLAT, t.deep, 0.6) + ship(p) + p(RIPPLE, t.land),
    lighthouse: (p, t, c) => p(FLAT, t.deep, 0.6) + p('M79 66L82.4 20H93.6L97 66Z', 'paper') + p('M81.4 34H94.6L95.4 44H80.6ZM79.8 55H96.2L97 64H79.2Z', c.accent, 0.85) + p(box(83, 11.6, 10, 9), 'hair-3') + p('M81.4 12L88 5.4L94.6 12Z', 'wood') + p(RIPPLE, t.land),
    river: (p, t) => p(HILLS, t.land) + p(WAVE, t.deep, 0.3) + p('M88 40Q68 52 80 62T44 78T30 97H66Q60 88 74 80T94 64T97 40Z', t.deep, 0.75),
    /* 二つの道の分かれ道 */
    fork: (p, t) => p(FLAT, t.land) + p(NEAR, t.deep, 0.25) + p('M40 97L45 87Q36 74 3 70V58Q42 60 50 77Q58 60 97 58V70Q64 74 55 87L60 97Z', 'paper'),
    walls: (p, t) => p(both('M3 24L6 24L6 28L9.4 28L9.4 24L13 24L13 28L16.4 28L16.4 24L20 24L20 70L3 70Z') + 'M18 44H22V48H28V44H34V48H40V44H60V48H66V44H72V48H78V44H82V70H18Z', t.deep, 0.75) + p(both('M7.4 40Q11.4 32 15.4 40L15.4 50L7.4 50Z'), t.ground) + p(FLAT, t.land) + p(NEAR, t.deep, 0.3),
  };

  /* ═════════ 描く ═════════ */
  /* p(形, 色の名前, 濃さ, 段階1での描き方, 部位)。形は1つか、重なりを穴にしない配列。
     段階1での描き方：省けば encounter の影（差し色と紙は淡い面）、[色, 濃さ] ならその面、null なら描かない。部位は data-part に出し、骨格の検査が測る */
  const PALE = ['bg-circle', 0.55];
  const path = (d, fill, op, part) => `<path${part ? ` data-part="${part}"` : ''} fill-rule="evenodd" d="${d}" fill="var(--pastel-fig-${fill})"${op === 1 ? '' : ` opacity="${op}"`}/>`;
  const painter = (choose) => (d, color, o = 1, first, part) => { const x = choose(color, o, first); return x ? [].concat(d).map((s) => path(s, x[0], x[1], part)).join('') : ''; };
  const brush = (stage) => painter((color, o, first) => (stage > 1 ? [color, o] : first === null ? null : first || (/^accent|^sand|^paper/.test(color) ? PALE : ['encounter', 1])));

  const hair = (p, c, a) => p(TOP[c.top], c.hair) + (c.top === 'band' ? p('M20.6 14.6Q50 22 79.4 14.6L81.6 19Q50 27 18.4 19Z', a.accent, a.depth) : '') + (BEARD[c.beard] ? p(BEARD[c.beard], c.hair) : '');
  const limb = (c) => (c.body === 'head' ? c.skin : c.hair);
  const sleeve = (c) => (c.cloth === 'blue-light' ? c.accent : c.cloth);   /* 水色の袖は背景の水色に溶けるので、差し色にする */
  /* 目・頬・口。小さい形と大きい形で同じ。
     目：縦長の白目（11.2×15.7＝頭の幅の16%・22%）、その半分の幅の瞳、光の点1つ。まぶたは肌の色の面で上から覆う。紙の上では白目が埋もれるので、一回り大きい面を敷く */
  /* c.set：10% の大きさでは、32px のとき白目が画素の境目にまたがってにじむので、目をわずかに寄せ、まぶたを浅くする */
  function eyes(p, c, book) {
    const [gx, gy] = GAZE[c.gaze], lid = n2(EYELID[c.eyelid] * (c.set ? 0.55 : 1)), ly = n2(26.75 + 15.7 * lid), lw = n2(5.9 * Math.sqrt(1 - (1 - 2 * lid) ** 2)), ck = book ? 29.6 : 26.4;
    const eye = (x) => (book ? p(oval(x, 34.6, 6.7, 9), 'hair-3', 0.55, null) : '') + p(oval(x, 34.6, 5.6, 7.85), 'eye-white', 1, ['eye-white', 0.7], 'eye')
      + p(oval(x + gx, n2(35.2 + gy), 2.9, 4.1), 'ink', 1, ['ink', 0.35], 'pupil') + p(oval(x + gx - 0.9, n2(33.5 + gy), 1.05, 1.25), 'eye-white', 1, null, 'light')
      + (lid ? p(book ? `M${n2(x - 6.6)} ${ly}A6.9 9.2 0 0 1 ${n2(x + 6.6)} ${ly}q-6.6 -4 -13.2 0Z` : `M${n2(x - lw)} ${ly}A5.9 8.15 0 0 1 ${n2(x + lw)} ${ly}q${-lw} -4 ${n2(-2 * lw)} 0Z`, book ? 'hair-4' : c.skin, 1, ['encounter', 0.45], 'lid') : '');
    return p(oval(ck, 45.6, 4, 2.6), 'cheek', c.cheek, null) + p(oval(100 - ck, 45.6, 4, 2.6), 'cheek', c.cheek, null)
      + eye(39 + (c.set || 0)) + eye(61 - (c.set || 0)) + p(c.mouth || 'M46.4 45Q50 49.8 53.6 45Q50 47 46.4 45Z', 'ink', 1, ['ink', 0.35], 'mouth');
  }
  /* 小さい形の姿勢。40% から、著者のポーズ（POSE の small）で傾き、腕を上げ、足を開く */
  function stance(c, stage) {
    const book = c.body !== 'head', out = book ? n2(50 - c.w - 7.6) : 0;
    if (stage < POSED) return { book, out, dx: 0, lean: 0, feet: book ? [35, 65] : [41.8, 58.2], left: book ? [out, 57.4] : [32.4, 70], up: 0, at: (x, y) => [x, y], turn: (d) => d };
    const q = POSE[c.pose].small, lean = book && stage === 5 ? 0 : q.lean, up = q.up || 11, dx = book ? 0 : -4, t = lean * Math.PI / 180;
    return { book, out, dx, lean, feet: q.feet, left: book ? [Math.max(3.6, out), 56 - up] : q.left, up: book ? up : 0,   /* 巻物は 100% でまっすぐ大きく開く */
      at: (x, y) => [n2(50 + dx + (x - 50) * Math.cos(t) - (y - 77) * Math.sin(t)), n2(77 + (x - 50) * Math.sin(t) + (y - 77) * Math.cos(t))], turn: (d) => `<g transform="translate(${dx} 0) rotate(${lean} 50 77)">${d}</g>` };
  }
  const elbow = ([x1, y1], [x2, y2]) => { const l = Math.hypot(x2 - x1, y2 - y1), o = Math.min(4, l * 0.22) * (x2 < x1 ? -1 : 1) / l; return arm(x1, y1, n2((x1 + x2) / 2 - (y2 - y1) * o), n2((y1 + y2) / 2 + (x2 - x1) * o), x2, y2); };
  function layer(name, c, stage, ratio) {
    const p = brush(stage), a = { accent: c.accent, depth: ACCENT[stage] }, t = TONE[c.tone || 'blue'], q = stance(c, stage), { book, turn } = q, item = ITEM[c.item], open = stage >= 4;
    const hand = (x, y) => p(oval(x, y, 3.4, 3.2), limb(c), 1, undefined, 'hand');
    switch (name) {
      case 'ground': return p(FIELD, t.ground);
      /* 水位：集めた割合の平方根。器の円を薄く敷き、満ちるほど色も濃くなる。80% からは器が場面の形に広がる */
      case 'water': {
        if (ratio == null) return '';
        const f = Math.sqrt(Math.max(0, Math.min(1, ratio))), y = n2(97 - 94 * f), h = Math.sqrt(Math.max(0, 47 * 47 - (y - 50) ** 2));
        if (open) { const e = y < 27 ? 24 - Math.sqrt(Math.max(0, 576 - (27 - y) ** 2)) : 0; return path(f > 0.999 ? FIELD : `M${n2(97 - e)} ${y}${y < 27 ? 'A24 24 0 0 1 97 27' : ''}V73a24 24 0 0 1 -24 24H27a24 24 0 0 1 -24 -24V${n2(Math.max(27, y))}${y < 27 ? `A24 24 0 0 1 ${n2(3 + e)} ${y}` : ''}Z`, t.water, n2(0.25 + 0.45 * f), 'water'); }
        return path(oval(50, 50, 47, 47), t.ground, 0.5) + path(f > 0.999 ? oval(50, 50, 47, 47) : `M${n2(50 - h)} ${y}A47 47 0 ${y < 50 ? 1 : 0} 0 ${n2(50 + h)} ${y}Z`, t.water, n2(0.25 + 0.45 * f), 'water');
      }
      case 'land': return LAND[c.land](p, t, c);
      /* 棚：80% で2段、100% で3段とも満ちる */
      case 'books': return [68, 53, 38].slice(0, stage === 5 ? 3 : 2).map((y, k) => [0, 1, 2, 3, 4].map((i) => { const h = [11, 9, 12, 10, 11][(i + k) % 5]; return p(box(n2(4 + i * 3.2), y - h, 2.8, h), t.books[(i + k * 2) % t.books.length]); }).join('') + p(box(3, y, 18, 2), 'wood')).join('');
      /* 差し色の輪。場面の縁を一周する */
      case 'rim': return p(box(0.2, 0.2, 99.6, 99.6, 26.8) + FIELD, c.accent);
      case 'shadow': return p(oval(50 + q.dx / 2, 86, stage >= POSED ? 21 : 17, 2.6), 'shadow', 1, ['shadow', 0.8]);
      case 'extra': return c.extra ? EXTRA[c.extra](p, a) : '';
      case 'base': return [0, 1].map((i) => p(bar(...q.at(book ? [37, 63][i] : [44, 56][i], 75), q.feet[i] + (i ? -1.2 : 1.2), 82.4), limb(c), 1, undefined, 'leg')).join('') + q.feet.map((x) => p(oval(x, 83.2, 4.6, 1.8), limb(c), 1, undefined, 'foot')).join('')
        + (book ? turn(page(p, c, { small: true })) : '') + p(stage >= POSED ? elbow(q.at(...(book ? [q.out + 10, 56] : [40.6, 64])), q.left) : book ? arm(q.out + 10, 57.6, q.out + 5, 60.6, ...q.left) : arm(40.6, 63.4, 34.4, 66, ...q.left), sleeve(c), 1, ['encounter', 1], 'arm') + hand(q.left[0], q.left[1] + (stage < POSED && !book ? 1 : 0))
        + (stage > 1 ? '' : p(book ? arm(90 - q.out, 57.6, 95 - q.out, 60.6, 100 - q.out, 57.4) : arm(59.4, 63.4, 65.6, 66, 67.6, 70), sleeve(c), 1, ['encounter', 1], 'arm') + hand(book ? 100 - q.out : 67.6, book ? 57.4 : 71))   /* 持ち物の無い出会いは、両手を下ろす */
        + (book ? '' : turn(p(TORSO, c.cloth, 1, ['encounter', 1], 'body') + p(HEAD, c.skin, 1, ['encounter', 1], 'head')));
      case 'costume': return turn(book ? BAND[c.band](p, a, false, c) : p(COSTUME[c.costume], 'paper', 1, null) + p(COSTUME[c.costume], a.accent, a.depth, ['bg-circle', 0.4]));
      case 'detail': return turn(book ? trim(p, c, a) : c.detail.map((k) => p(DETAIL[k](c), k === 'belt' ? 'wood' : 'paper')).join(''));
      case 'face': return turn((book ? '' : p(HEAD, c.skin, 1, ['bg-circle', 0.7]) + hair(p, c, a)) + (c.d ? `<g transform="translate(0 ${c.d})">${eyes(p, c, book)}</g>` : eyes(p, c, book)));
      /* 持ち物と、それを持つ腕と手。手は小さな丸いミトン形。40% からは高く掲げ、一回り大きく見せる */
      case 'item': {
        if (book) {
          const h = stage >= POSED ? [Math.min(96.4, 100 - q.out), 56 - q.up] : [100 - q.out, 57.4], on = c.item === 'lines' || c.item === 'seal', thing = item.draw(p, stage, a, c);
          return (on ? turn(thing) : '') + p(stage >= POSED ? elbow(q.at(90 - q.out, 56), h) : arm(90 - q.out, 57.6, 95 - q.out, 60.6, ...h), sleeve(c), 1, undefined, 'arm') + (on ? '' : q.up ? `<g transform="translate(0 ${-q.up})">${thing}</g>` : thing) + hand(...h);
        }
        const k = stage >= POSED ? 1.14 : 1, [hx, hy] = (item.hold || HOLD).map((v, i) => n2([98, 85][i] - ([98, 85][i] - v) * k)), thing = item.draw(p, stage, a, c), from = q.at(60, 65);
        return p(k > 1 ? elbow(from, [hx - 1, hy]) : arm(60, 65, (60 + hx) / 2 - 1, Math.max(65, hy) + 1.4, hx - 1, hy), sleeve(c), 1, undefined, 'arm') + (k > 1 ? `<g transform="translate(${n2(98 * (1 - k))} ${n2(85 * (1 - k))}) scale(${k})">${thing}</g>` : thing) + hand(hx, hy);
      }
    }
    return '';
  }
  const sized = (inner, k, op) => (k === 1 && op === 1 ? inner : `<g${k === 1 ? '' : ` transform="translate(${n2(50 * (1 - k))} ${n2(85 * (1 - k))}) scale(${k})"`}${op === 1 ? '' : ` opacity="${op}"`}>${inner}</g>`);   /* 足元（50, 85）を動かさずに縮める */
  const svg = (cls, view, inner, name) => `<svg class="${cls}" viewBox="${view}" ${name ? `role="img" aria-label="${name}"` : 'aria-hidden="true"'} focusable="false">${inner}</svg>`;
  const ok = (name, stage) => Object.hasOwn(CAST, name) && stage >= 1 && stage <= 5;

  /* キャラ。o：{ ratio 集めた割合（渡すと水位を描く）, near 次の段階が近い（次に出るレイヤーを影で重ねる）, look 検査用：視線と目の開き方の差し替え } */
  function character(name, stage, o = {}) {
    if (!ok(name, stage)) return '';
    const at = (s) => ({ ...figure(name, s), ...o.look }), one = (l, s) => `<g class="pf-${l.name}">${layer(l.name, at(s), s, o.ratio)}</g>`;
    const body = (s) => sized(LAYERS.filter((l) => FIGURE.includes(l.name) && s >= l.from).map((l) => one(l, s)).join(''), SIZE[s], s === 1 ? 0.75 : 1);
    /* 次の段階の影：大きさ・ポーズ・開き方が変わるときは次の姿を後ろに、新しい背景・輪はその場所に、薄く重ねる */
    const soon = o.near && stage < 5 ? stage + 1 : 0, moves = soon && (soon <= POSED || (soon === 5 && at(5).body !== 'head'));
    const back = LAYERS.filter((l) => !FIGURE.includes(l.name)).map((l) => (stage >= l.from ? one(l, stage) : soon === l.from ? `<g class="pf-${l.name} is-next" opacity="${NEXT}">${layer(l.name, at(soon), soon)}</g>` : '')).join('');
    return svg('pl-char', '0 0 100 100', back + (moves ? `<g class="pf-next is-next" opacity="${NEXT}">${body(soon).replace(/ class="pf-\w+"/g, '').replace(/ data-part="\w+"/g, '')}</g>` : '') + body(stage), name).replace('<svg ', `<svg data-stage="${stage}" `);
  }
  /* 顔（声の列）。色の付いた姿の、胸から上 */
  function face(name) {
    if (!ok(name, 2)) return '';
    const book = CAST[name].body !== 'head';   /* 巻物は、両端の軸と印まで入れて、人と取り違えない形にする */
    return svg('pl-face', book ? '-1 -8 102 102' : '12 0 76 76', (book ? ['base', 'costume', 'face', 'item'] : ['base', 'costume', 'face']).map((l) => `<g class="pf-${l}">${layer(l, figure(name, 2), 2)}</g>`).join(''));
  }
  /* まだ出会っていない人の影：1色で、顔も持ち物も名前も無い */
  function silhouette(name) {
    if (!ok(name, 1)) return '';
    const c = figure(name, 1), p = painter(() => [TONE[c.tone || 'blue'].still, 1]);
    const base = layer('base', c, 1).replace(/ data-part="[^"]*"/g, '').replace(/ opacity="[^"]*"/g, '').replace(/fill="var\([^)]*\)"/g, `fill="var(--pastel-fig-${TONE[c.tone || 'blue'].still})"`);
    return svg('pl-still', '0 0 100 100', sized(base + (c.body === 'head' ? hair(p, c, { accent: c.accent, depth: 1 }) : ''), SIZE[1], 0.6));
  }


  /* ═════════ 大きい形：ポーズを取り、足場・持ち物と重なる ═════════
     座標は小さい形と同じ 100×100 に、まわりの余白を足したもの。体と頭は同じ形のまま、傾けて置く */
  const SHADE = { 'skin-1': 'skin-1-shade', 'skin-2': 'skin-2-shade', 'skin-3': 'skin-3-shade', paper: 'paper-shade', wood: 'wood-shade', 'hair-4': 'hair-3', 'hair-3': 'hair-2', 'hair-2': 'hair-1', 'blue-light': 'blue-base', 'blue-base': 'blue-deep', 'sand-light': 'sand-base', 'sand-base': 'sand-deep' };
  const shadeOf = (color) => (color === 'coat' ? 'coat-shade' : /^accent/.test(color) ? color + '-shade' : SHADE[color] || null);   /* 一番濃い色（hair-1・blue-deep・sand-deep）には、陰影の面を足さない */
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
  const card = (p, y) => p(box(-6, y, 112, 20, 5), 'paper-shade') + p(box(-6, y, 112, 16.6, 5), 'eye-white') + p(box(6, y + 6, 50, 2.4, 1.2) + box(6, y + 11, 36, 2.4, 1.2), 'hair-4');

  /* 足場と相手。出会いの段階から、淡い姿で描く（持ち物の数には入れない）。a＝差し色 */
  const PERCH = {
    card: (p) => card(p, 84),
    edge: (p) => card(p, 78),
    steps: (p) => block(p, -4, 84, 108, 6, 12, 'hair-4') + block(p, 62, 90, 42, 5, 9, 'hair-4'),
    road: (p) => block(p, -4, 84, 108, 7, 11, 'paper', 5) + p(oval(14, 88, 5, 1.4) + oval(74, 88.6, 7, 1.5), 'paper-shade'),
    quay: (p) => p(box(-4, 95, 108, 10, 5), 'blue-base') + p('M2 98q5 -3 10 0t10 0t10 0t10 0t10 0t10 0t10 0t10 0t10 0v1.8q-5 3 -10 0t-10 0t-10 0t-10 0t-10 0t-10 0t-10 0t-10 0t-10 0Z', 'blue-light') + [8, 86].map((x) => p(box(x, 80, 7, 20, 2), 'wood-shade')).join('') + block(p, -2, 76, 104, 5, 5, 'wood'),
    sheep: (p) => block(p, -6, 84, 112, 6, 10, 'hair-4', 5) + g('translate(-5 -1)', p([[7, 89], [33, 89], [13, 90], [27, 90]].map(([x, y]) => bar(x, 80, x, y, 4)), 'ink')
      + p([[6, 75, 8], [13, 68, 9], [23, 65, 9.6], [33, 68, 9], [38, 76, 8], [30, 82, 9], [18, 83, 10], [8, 81, 7.6]].map(([x, y, r]) => oval(x, y, r, r)), 'hair-4') + p([[7, 72, 7], [14, 66, 8], [23, 63.4, 8.4], [32, 67, 7.6], [22, 75, 11], [12, 76, 8]].map(([x, y, r]) => oval(x, y, r, r)), 'eye-white')
      + p(oval(3, 73, 6.4, 8), 'hair-3') + p(oval(2.4, 72.2, 5.6, 7), 'hair-4') + p(oval(0.4, 71.4, 1.1, 1.7) + oval(5, 71.4, 1.1, 1.7), 'ink') + p('M7.6 67.6Q13 66 14 70Q10.6 72.6 8 70.4Z', 'hair-3')),
    post: (p) => block(p, -4, 84, 110, 6, 10, 'paper', 5) + p(box(89, 2, 7, 86, 2), 'wood-shade') + p(box(89, 2, 4.6, 86, 2), 'wood'),
    /* 机・書見台・台は、体の右横に置く */
    desk: (p) => block(p, -6, 84, 112, 5, 9, 'hair-4', 5) + p(box(73, 76, 5, 13, 1.6) + box(99, 76, 5, 13, 1.6), 'wood-shade') + block(p, 69, 70, 39, 4, 4, 'wood'),
    stand: (p) => card(p, 84) + block(p, 70, 74, 37, 4, 11, 'wood'),
    rock: (p) => p('M-6 98Q-6 85 10 83H90Q106 85 106 98Q106 103 98 103H2Q-6 103 -6 98Z', 'paper-shade') + p('M-2 89Q0 83 12 83H88Q100 83 102 89Q86 93 50 92Q14 93 -2 89Z', 'paper'),
    five: (p) => [['blue-base', 12, 64], ['paper', 8, 68], ['hair-3', 11, 67], ['blue-base', 6, 72], ['hair-4', 9, 70]].map(([c, x, w], i) => tome(p, x, 77 + i * 5.6, w, 5.8, c)).join(''),
    lectern: (p) => block(p, -6, 84, 112, 6, 10, 'hair-4', 5) + p(box(84, 72, 6.4, 17), 'wood-shade') + p(box(84, 72, 4, 17), 'wood') + p(box(74, 86, 27, 4.4, 2), 'wood-shade') + p('M69 70.6H107V77H69Z', 'wood-shade') + p('M68 69H107V73.6H68Z', 'wood'),
    books: (p) => [['hair-3', 4, 82], ['blue-base', -2, 92], ['paper', 2, 86], ['blue-base', -4, 100]].map(([c, x, w], i) => tome(p, x, 77 + i * 6.8, w, 7, c)).join(''),
    wall: (p) => p(box(-6, 80, 112, 24, 2), 'sand-deep') + p([-6, 88].map((x) => box(x, 67, 18, 16, 1.6)).join(''), 'sand-deep') + p([-6, 88].map((x) => box(x, 67, 15.4, 14, 1.4)).join('') + box(-6, 77, 112, 5, 1.4), 'sand-base')
      + p([[-3, 85, 24], [24, 85, 24], [52, 85, 22], [77, 85, 26], [-4, 93, 16], [15, 93, 25], [43, 93, 24], [70, 93, 33]].map(([x, y, w]) => box(x, y, w, 6, 1)).join(''), 'sand-base'),
  };
  /* 持ち物（大きい形）。10% から。手は後から上に重ねる */
  const HOLDING = {
    letter: (p, a) => g('translate(71 55) rotate(4)', spread(p, 33, 21, ruled(p, 7, 19, [5, 9, 13])) + p('M14 20.4H20.6V32L17.4 29L14 32Z', a.shade) + p('M14 20.4H18.4V29.8L17.4 29L14 32Z', a.accent, a.depth)),
    /* 影（淡い箱）と実体（濃い箱） */
    boxes: (p, a) => p(box(72, 60, 15, 14, 1.4), 'shadow') + p(box(71, 57, 17, 4.6, 1.4), 'encounter') + p(box(89.4, 60, 16, 14, 1.4), a.shade) + p(box(89.4, 60, 12.6, 14, 1.4), a.accent, a.depth) + p(box(88.4, 56.4, 18, 5, 1.4), 'hair-1') + p(box(95.4, 61.4, 4, 5, 1), 'hair-3'),
    staff: (p, a) => p(bar(93, 90, 99, 32, 4.4), 'wood-shade') + p(bar(92.4, 90, 98.4, 32, 2.8), 'wood') + p(oval(99, 30, 5, 5), 'wood-shade') + p(oval(98.2, 29.2, 4, 4), 'wood') + p('M94.6 42L101 42.7L100.4 48L94 47.3Z', a.accent, a.depth),
    cane: (p, a) => g('translate(20 0)', p(bar(58, 70, 58, 100, 4.6), 'wood-shade') + p(bar(57.4, 70, 57.4, 100, 2.8), 'wood') + p(box(47, 67, 22, 6, 3), 'wood-shade') + p(box(47, 67, 21, 4, 2), 'wood') + p(box(55.6, 84, 4.8, 5), a.accent, a.depth)),
    crook: (p, a) => g('translate(1 0)', p(bar(90, 90, 93, 34, 4.4), 'wood-shade') + p(bar(89.4, 90, 92.4, 34, 2.8), 'wood') + p('M90.8 36C87 16 108 14 107.6 29Q107 35 101.6 35Q99 34.4 99.6 31.4Q103 31 102.8 27.6C102 21 94 23 95.2 36Z', 'wood') + p('M89.6 44L95 44.3L94.7 50L89.3 49.7Z', a.accent, a.depth)),
    boards: (p, a) => p('M95 5V18.6H76L68 11.8L76 5Z', a.shade) + p('M95 5V16.4H76L68 10.7L76 5Z', a.accent, a.depth) + p('M87 21V34.6H100L109 27.8L100 21Z', a.shade) + p('M87 21V32.4H100L109 26.7L100 21Z', a.accent, a.depth),
    quill: (p, a) => p('M72 66.6L98 66L103 71L71 71.4Z', 'paper-shade') + p('M72 66.6L98 66L101.6 69.6L71.4 70Z', 'paper') + p('M76 67.6L88 67.4V68.6L75.6 68.8Z', 'ink', 0.3)
      + p('M81 62Q72 36 98 12Q109 36 88 58L83.4 66Z', a.shade) + p('M81 62Q73 38 97 15Q104 36 86 56L82.4 64.6Z', a.accent, a.depth) + p('M80.6 65.6Q82 46 94 27Q92 46 82.8 65.6Z', 'paper') + p('M79 69.6L80.2 63.4L83.4 64.6Z', 'ink'),
    scroll: (p, a) => g('translate(80 42) rotate(4)', p(box(0, 0, 25, 40), 'paper') + p(box(21.4, 0, 3.6, 40) + box(0, 0, 25, 3), 'paper-shade') + ruled(p, 4.6, 14, [8, 12.4, 27, 31.4]) + p(box(4.6, 18, 14, 4.4, 1), a.accent, a.depth) + [-3, 38].map((y) => p(box(-3, y, 31, 6, 3), 'wood-shade') + p(box(-3, y, 30, 3.8, 1.9), 'wood')).join('')),
    thread: (p, a) => p('M62 77H66.4V105H62Z', a.shade) + p('M62 77H65V105H62ZM62 78Q62 69 76 69.6T90 58.4L92.4 60Q88.6 73 76.4 72.8T65 79Z', a.accent, a.depth),
    lamp: (p, a) => g('translate(9.4 1.4)', p('M91.6 57.6Q85.6 50 92.4 40.4Q99 50.4 95 57.6Z', 'hair-3') + p('M92.2 57.4Q89.8 52.4 92.8 48Q95.8 53 94.2 57.4Z', 'paper')) + g('translate(0 1.4)', p('M67 62A5.4 5.4 0 1 1 73 68Q69 68 67 62ZM70 62.4A2.4 2.4 0 1 0 72.4 60Q70 60.4 70 62.4ZM71 60.4H94Q99 60 100.4 56.4H106Q106.6 68 93 71H78Q71 68 71 60.4Z', a.shade) + p('M71 60.4H94Q99 60 100.4 56.4H106Q104 64 92 66.4H76Q72 64.6 71 60.4Z', a.accent, a.depth)),
    hexapla: (p, a) => g('translate(70 56) rotate(3)', spread(p, 34, 21, p([0, 2, 4].map((i) => box(4.8 + i * 4.2, 3.4, 2.8, 13.6)).join(''), a.accent, a.depth) + p([1, 3, 5].map((i) => box(4.8 + i * 4.2, 3.4, 2.8, 13.6)).join(''), 'hair-3'))),
    history: (p, a) => g('translate(58 66) rotate(4)', spread(p, 28, 15, ruled(p, 6, 17, [3.4, 7]) + p(box(6, 10.4, 8, 2.6), a.accent, a.depth))),
  };
  /* 体そのものに付く印（傾きも体と同じ）：封印と、開いた説教の行 */
  const ONBODY = {
    seal: (p, a, c) => { const k = c.d ? 0.8 : 1; return p(oval(50, 60.6, 9.4 * k, 9 * k), a.shade) + p(oval(49.4, 60, 8.2 * k, 7.8 * k), a.accent, a.depth) + p(oval(49.4, 60, 4.8 * k, 4.5 * k), 'paper', 0.45); },
    lines: (p, a) => p('M70 60.6H76V84L73 81L70 84Z', a.shade) + p('M70 60.6H74.4V82.4L73 81L70 84Z', a.accent, a.depth),   /* 説教のしおり */
  };
  /* ポーズ。hip 腰の位置／k 体の大きさ／lean 体の傾き／tilt 頭の傾き（人だけ。体に足す）／feet 両足／left・right 手の位置／perch 足場・相手／hold 持ち物／small 小さい形の姿勢（傾き・左手・両足。巻物の左手は共通）。
     使うのは 40% から。出会いと 10% は全員同じ静かな立ち姿（CALM）で、足場も無い。
     足場と持ち物は体の横か下に置き、胴と両脚を隠さない（重なるのは端だけ） */
  const POSE = {
    offer: { hip: [35, 76.6], k: 0.9, lean: 6, tilt: -5, feet: [[25, 83.4], [44, 83.4]], left: [70, 75], right: [71, 60], perch: 'steps', hold: 'letter', small: { lean: 6, left: [13, 56], feet: [37, 62] } },          /* 書簡を両手で広げて差し出す */
    hug: { hip: [31, 77], k: 0.76, lean: 9, feet: [[21, 83.4], [43, 83.4]], left: [-4, 47], right: [90, 57], perch: 'stand', hold: 'boxes', small: { lean: 4, feet: [33, 68] } },                     /* 二つの小箱を抱えるように、身を乗り出す */
    walk: { hip: [43, 76.6], k: 0.9, lean: 7, tilt: -4, feet: [[30, 82.6], [58, 83.4]], left: [15, 71], right: [95.4, 63], perch: 'road', hold: 'staff', small: { lean: 7, left: [15, 68], feet: [33, 65] } },        /* 杖をついて歩く */
    quay: { hip: [42, 77], k: 0.9, lean: 4, tilt: -3, feet: [[33, 87.4], [51, 87.4]], left: [75, 69], right: [80, 65.6], perch: 'quay', hold: 'cane', small: { lean: -5, left: [14, 62], feet: [38, 60] } },          /* 杖に両手を重ね、港の縁に座る */
    sheep: { hip: [62, 76.6], k: 0.88, lean: -7, tilt: 1, feet: [[53, 83.4], [71, 83.4]], left: [31, 66], right: [93, 63], perch: 'sheep', hold: 'crook', small: { lean: -7, left: [12, 65], feet: [37, 62] } },     /* 羊に寄り添う */
    peek: { hip: [48, 76.6], k: 0.84, lean: 9, feet: [[36, 83.4], [61, 83.4]], left: [3, 44], right: [104, 54], perch: 'card', hold: 'lines', small: { lean: 4, feet: [32, 68] } },                  /* 開いた説教の巻物が、身を乗り出す */
    lean: { hip: [33, 77], k: 0.76, lean: 8, feet: [[22, 83.4], [45, 83.4]], left: [-3, 47], right: [91, 37.4], perch: 'post', hold: 'boards', small: { lean: -4, feet: [33, 68] } },                   /* 二つの道の標識に寄りかかる */
    embrace: { hip: [50, 77.6], k: 0.82, lean: -8, feet: [[38, 88], [62, 88]], left: [10, 57], right: [58, 66], perch: 'edge', hold: 'seal', small: { lean: -4, feet: [33, 67] } },                    /* 封を破るように、身を乗り出して座る */
    write: { hip: [31, 77], k: 0.76, lean: 7, feet: [[21, 83.4], [43, 83.4]], left: [-4, 47], right: [82, 59], perch: 'desk', hold: 'quill', small: { lean: -4, up: 7, feet: [33, 68] } },                   /* 羽根ペンで書き留める */
    point: { hip: [39, 76.4], k: 0.9, lean: 7, tilt: -6, feet: [[28, 82.6], [49, 82.6]], left: [80, 73], right: [80, 55], perch: 'rock', hold: 'scroll', small: { lean: 6, left: [11, 52], feet: [37, 62] } },        /* 巻物を広げ、行を指差す */
    thread: { hip: [42, 77], k: 0.9, lean: -4, tilt: 6, feet: [[32, 87.4], [52, 87.4]], left: [11, 76], right: [91, 58], perch: 'five', hold: 'thread', small: { lean: -6, left: [10, 56], feet: [38, 61] } },         /* 五巻の書物の山に座り、つなぐ糸を引く */
    lectern: { hip: [36, 76.6], k: 0.9, lean: 9, tilt: -3, feet: [[25, 83.4], [46, 83.4]], left: [12, 72], right: [71, 68.4], perch: 'lectern', hold: 'lamp', small: { lean: 7, left: [14, 64], feet: [36, 60] } },   /* 書見台に寄りかかり、ランプに身を寄せる */
    pile: { hip: [37, 77], k: 0.9, lean: 5, tilt: 1, feet: [[27, 87.4], [47, 87.4]], left: [6, 76.4], right: [71, 61], perch: 'books', hold: 'hexapla', small: { lean: 5, left: [11, 54], feet: [37, 61] } },          /* 書物の山の縁に座り、六欄の巻物を広げる */
    wall: { hip: [38, 77], k: 0.9, lean: -3, tilt: 5, feet: [[29, 87.4], [48, 87.4]], left: [13, 76], right: [72, 66], perch: 'wall', hold: 'history', small: { lean: -6, left: [12, 60], feet: [38, 61] } },          /* 城壁の縁に座り、歴史の巻物を膝の脇に置く */
  };
  /* 肩から出て、肘で一度曲がり、丸い手で終わる腕 */
  function reach(p, c, [x1, y1], [x2, y2]) {
    const l = Math.hypot(x2 - x1, y2 - y1), h = limb(c), o = Math.min(8, l * 0.28) * (x2 < x1 ? -1 : 1) / l, ex = n2((x1 + x2) / 2 - (y2 - y1) * o), ey = n2((y1 + y2) / 2 + (x2 - x1) * o);   /* 肘は下の側へ */
    return p(arm(x1, y1, ex, ey, x2, y2), sleeve(c), 1, undefined, 'arm') + p(oval(x2, y2, 4, 3.8), shadeOf(h) || h, 1, undefined, 'hand') + (shadeOf(h) ? p(oval(n2(x2 - 0.5), n2(y2 - 0.5), 3.3, 3.1), h) : '');
  }
  /* 静かな立ち姿：体の座標（足元の線 y=85）で描き、足元を動かさずに縮める */
  const CALM = (c) => ({ hip: [50, 77], k: 1, lean: 0, tilt: 0, feet: c.body === 'head' ? [[42.6, 82.2], [57.4, 82.2]] : [[36, 82.2], [64, 82.2]], left: c.body === 'head' ? [32, 71] : [n2(42.4 - c.w), 54.6] });
  const LINE = 88;   /* 大きい形の足元の線。絵の下から15%。全員・全段階で同じ */
  function posed(c, stage) {
    const calm = stage < POSED, q = calm ? CALM(c) : POSE[c.pose], own = POSE[c.pose];
    const p = stage > 1 ? vivid : pale, a = { accent: c.accent, shade: shadeOf(c.accent) || c.accent, depth: ACCENT[stage] }, book = c.body !== 'head', { hip, k } = q, t = q.lean * Math.PI / 180;
    const at = (x, y) => { const u = (x - 50) * k, v = (y - 77) * k; return [n2(hip[0] + u * Math.cos(t) - v * Math.sin(t)), n2(hip[1] + u * Math.sin(t) + v * Math.cos(t))]; };   /* 体の座標 → 絵の座標 */
    const look = eyes(stage > 1 ? vivid : brush(1), c, book), face = c.d ? g(`translate(0 ${c.d})`, look) : look, side = book ? 50 - c.w + 2 : 39.6;
    const legs = q.feet.map(([x, y], i) => { const [u, v] = at((book ? [37, 63] : [44, 56])[i], 75); return p(bar(u, v, x, y), limb(c), 1, undefined, 'leg') + p(oval(n2(x + (i ? 1.2 : -1.2)), n2(y + 0.8), 4.8, 2.1), shadeOf(limb(c)) || limb(c), 1, undefined, 'foot'); }).join('');
    const mark = ONBODY[own.hold] && stage > 1 ? `<g data-part="hold">${ONBODY[own.hold](p, a, c)}</g>` : '';
    const upper = book ? page(p, c) + BAND[c.band](p, a, true, c) + (stage >= 3 ? trim(p, c, a) : '') + mark + face
      : thick(p, TORSO, c.cloth, 1, [40, 58], 0.95, 'body') + p('M39 61Q50 71 61 61L63 66.6Q50 75.6 37 66.6Z', shadeOf(c.cloth) || c.cloth, 1, null)   /* 頭が体に落とす影 */
        + thick(p, COSTUME[c.costume], c.accent, 1, [42, 57], 0.95) + (stage >= 3 ? c.detail.map((d) => p(DETAIL[d](c), d === 'belt' ? 'wood' : 'paper')).join('') : '')
        + g(`rotate(${q.tilt} 50 60)`, p(HEAD, shadeOf(c.skin), 1, undefined, 'head') + p(oval(48.6, 31.2, 32.8, 25.4), c.skin)
          + thick(p, TOP[c.top], c.hair, 1, [22, 8], 0.965) + (c.top === 'band' ? p('M20.6 14.6Q50 22 79.4 14.6L81.6 19Q50 27 18.4 19Z', a.accent, a.depth) : '') + (BEARD[c.beard] ? thick(p, BEARD[c.beard], c.hair, 1, [42, 42], 0.955) : '') + face);
    const upright = g(`translate(${hip.join(' ')}) rotate(${q.lean}) scale(${k}) translate(-50 -77)`, upper), low = book ? 58 : 66;
    if (calm) {
      const item = ITEM[c.item], hold = !mark && stage > 1 ? `<g data-part="hold">${item.draw(p, stage, a, c)}</g>` : '', right = book ? [n2(57.6 + c.w), 54.6] : stage > 1 ? item.hold || HOLD : [68, 71], s = own.k * SIZE[stage];
      return g(`translate(${n2(50 - 50 * s)} ${n2(LINE - 85 * s)}) scale(${+s.toFixed(4)})`, p(oval(50, 86, 19, 2.6), 'shadow', 1, ['shadow', 1]) + legs + upright + hold + reach(p, c, at(side, low), q.left) + reach(p, c, at(100 - side, low), right));
    }
    const sole = Math.max(...q.feet.map(([, y]) => y)) + 2.9, hold = mark ? '' : `<g data-part="hold">${HOLDING[q.hold](p, a)}</g>`;
    const sits = q.feet[0][1] > 85, touch = p(oval(hip[0], sits ? 79 : 85, sits ? 17 : 16, 2.1), 'shadow', sits ? 0.7 : 1);   /* 足場に落ちる影 */
    const extra = stage === 5 && c.extra && SECOND[c.extra] ? `<g class="pf-extra">${SECOND[c.extra](p, a)}</g>` : '';
    return p(oval(50, 102.4, 46, 3.2), 'shadow', 0.7) + g(`translate(0 ${n2(LINE - sole)})`, `<g data-part="perch">${PERCH[q.perch](p, a)}</g>` + touch + legs + upright + hold + reach(p, c, at(side, low), q.left) + reach(p, c, at(100 - side, low), q.right) + extra);
  }
  const behindAt = (inner) => g('translate(-10 -14) scale(1.2)', inner);   /* 小さい形の場面を、絵いっぱいに広げる */
  /* 大きい形。出会いと 10% は立ち姿だけ、40% でポーズと足場とカード、80% で土地の場面、100% で差し色の輪 */
  function scene(name, stage) {
    if (!ok(name, stage)) return '';
    const c = figure(name, stage);
    const bg = ['ground', 'land', 'books', 'rim'].filter((k) => stage >= LAYERS.find((l) => l.name === k).from).map((k) => `<g class="pf-${k}">${layer(k, c, stage)}</g>`).join('');
    const body = `<g class="pf-pose" data-pose="${stage < POSED ? 'calm' : c.pose}">${posed(c, stage)}</g>`;
    return svg('pl-scene-pic', '-10 -14 120 120', (stage === POSED ? path(box(-6, 0, 112, 98, 20), 'bg-cream', 1) : '') + (bg && behindAt(bg)) + (stage === 1 ? `<g opacity="0.8">${body}</g>` : body), name).replace('<svg ', `<svg data-stage="${stage}" `);
  }
  const SECOND = {   /* 100% で足す2つ目。羊と書見台は、大きい形では足場・相手として初めからある */
    letters: (p, a) => g('translate(-2 1)', p(box(4, 72, 25, 7.4, 1.4) + box(5, 78, 23, 5.4, 1.4), 'paper-shade') + p(box(4, 72, 25, 5.6, 1.4) + box(5, 78, 23, 4, 1.4), 'paper') + p(box(14, 72, 4.6, 11.4), a.shade) + p(box(14, 72, 3, 11.4), a.accent)) + p(oval(15, 71, 4, 3.8), 'skin-2-shade') + p(oval(14.5, 70.5, 3.3, 3.1), 'skin-2'),
    inkpot: (p) => g('translate(-4 -9.6)', p('M-1 83H13V86H11.6Q14.6 92.4 10 92.4H2Q-2.6 92.4 .4 86H-1Z', 'ink') + p(box(-1, 82, 14, 2.2, 1.1), 'hair-1')),
  };

  /* ═════════ 案内役「おしゃべりロバ」（キュー #861、試作） ═════════
     証人14体とは別枠で、段階も索引の鍵も持たない。体の座標は証人と同じ（頭 y=5–60.6、足元 y=85）。長く細い耳だけ頭の外へ出す。横長の鼻先と小さな鼻孔も、線でなく色の面で描く。
     顔（donkeyFace）はアプリの顔とファビコン用で、顔と耳を正方形いっぱいに置く（参考：Duo のアプリアイコン）。表情は FACE の1行ずつで、瞳・まぶた・口・耳の倒れ方だけを替える。
     fur 毛／hair たてがみ・蹄（手と足）・尾の房／muzzle 鼻先と腹／inner 耳の内側／nostril 鼻孔／lid まぶた／accent 首のスカーフ／ground 顔の背景（差し色は青だけ） */
  const DONKEY = { name: 'おしゃべりロバ', body: 'beast', fur: 'coat', cloth: 'coat', hair: 'dark', muzzle: 'hair-4', inner: 'skin-1', nostril: 'dark', lid: 'coat-shade', accent: 'blue-base', ground: 'blue-deep', gaze: 'front', eyelid: 'open', cheek: 0.7 };
  /* 灰色は43色に無いので、白っぽい hair-4 の上に ink を薄く重ねて作る（新しい色は足さない）。値は ink の濃さ */
  const GREY = { 'pale-shade': 0.14, coat: 0.33, 'coat-shade': 0.5, dark: 0.82 };
  const GREY_SHADE = { coat: 'coat-shade', 'hair-4': 'pale-shade' };
  const furry = (d, color, o = 1, first, part) => (color in GREY ? vivid(d, 'hair-4', o, first, part) + vivid(d, 'ink', GREY[color] * o) : vivid(d, color, o, first, part));
  /* 耳：付け根→曲がり→先の曲線に沿った、細長い葉の形。[曲がり, 先]、w は幅、a–b は曲線のどこからどこまでか */
  const leaf = (base, [bend, tip], w, a = 0, b = 1) => {
    const N = 36, at = Array.from({ length: N + 1 }, (_, i) => {
      const u = i / N, t = a + (b - a) * u, q = 1 - t, [x, y] = [0, 1].map((m) => q * q * base[m] + 2 * q * t * bend[m] + t * t * tip[m]);
      const [dx, dy] = [0, 1].map((m) => q * (bend[m] - base[m]) + t * (tip[m] - bend[m])), l = Math.hypot(dx, dy) || 1;
      return { x, y, nx: -dy / l, ny: dx / l, r: w / 2 * (a ? Math.sin(Math.PI * u) ** 0.7 : (0.62 + 0.38 * Math.sin(Math.PI * Math.min(1, u * 1.15))) * (1 - u ** 3.4) ** 0.8) };
    });
    /* 曲がりの内側で輪郭が折り重なる点は捨て、1つの折れ目にする */
    const side = (k) => at.map((c) => [c.x + c.nx * c.r * k, c.y + c.ny * c.r * k]).filter(([x, y]) => at.every((c) => Math.hypot(x - c.x, y - c.y) >= c.r * 0.9)).map(([x, y]) => `${n2(x)} ${n2(y)}`);
    return `M${side(1).join('L')}L${side(-1).reverse().join('L')}Z`;
  };
  const SHUT = 'M45 52.6Q50 58.4 55 52.6Q50 55.2 45 52.6Z', TALK = 'M43.4 50.8Q50 53 56.6 50.8Q57.4 60.6 50 60.6Q42.6 60.6 43.4 50.8Z';   /* 口：閉じた弧と、開いた口 */
  /* 姿。ears 左右の耳の [曲がり, 先]／tail スカーフの端の流れ／back 尾の先。ほかは POSE と同じ */
  const REST = [[[25, -34], [-6, -29]], [[77, -36], [111, -14]]];
  const DONKEY_POSE = {
    stand: { lean: 0, tilt: 0, gaze: 'front', ears: REST, feet: [[41.6, 82.2], [58.4, 82.2]], left: [27, 73], right: [73, 73], tail: 0, back: [83, 79] },
    walk: { lean: 5, tilt: -3, gaze: 'side', ears: [[[12, -24], [-16, -6]], [[70, -30], [54, -33]]], feet: [[33, 80.4], [67, 82.2]], left: [24, 64], right: [78, 68], tail: 38, back: [13, 75], perch: 'road' },
    talk: { lean: -3, tilt: 7, gaze: 'side', ears: [[[27, -24], [6, -29]], [[82, -22], [109, -6]]], feet: [[40, 82.2], [59, 82.2]], left: [28, 72], right: [89, 57], tail: 0, back: [16, 79], mouth: TALK },
    four: { lean: 0, tilt: 0, gaze: 'front', ears: REST, tail: 0, legs: 4 },   /* 四足の案（見比べる用） */
  };
  const PLUMP = 'M50 56C61 56 67.4 62 67.4 69.4Q67.4 77.4 50 77.4Q32.6 77.4 32.6 69.4C32.6 62 39 56 50 56Z';   /* 短く丸い胴 */
  const MANE = 'M38.6 9Q38 -3.4 46.4 -2.6Q49 -8 55 -4.4Q62.6 -3 61.4 9Q60.6 18.6 52 21Q53.4 16.4 50 15.6Q46.4 19.4 41.6 18Q43.4 14.4 38.6 9Z';
  const greyShade = (color) => GREY_SHADE[color] || (color in GREY ? null : shadeOf(color));
  const padded = (p, d, color, o, [x, y], k = 0.94, part) => (greyShade(color) ? p(d, greyShade(color), o, undefined, part) + g(`translate(${n2(x * (1 - k))} ${n2(y * (1 - k))}) scale(${k})`, p(d, color)) : p(d, color, o, undefined, part));
  function donkeyHead(p, c, q) {
    const ear = (x, e) => p(leaf([x, 17], e, 16), 'coat-shade', 1, undefined, 'ear') + p(leaf([x, 17], e, 13.4, 0, 0.985), c.fur) + p(leaf([x, 17], e, 7.4, 0.16, 0.9), c.inner);
    return ear(33, q.ears[0]) + ear(67, q.ears[1]) + p(HEAD, 'coat-shade', 1, undefined, 'head') + p(oval(48.6, 31.2, 32.8, 25.4), c.fur)
      + p(MANE, c.hair) + p(oval(50, 53, 27.6, 10.6), 'pale-shade') + p(oval(49.4, 52.2, 26.4, 9.6), c.muzzle, 1, undefined, 'muzzle') + p(oval(36, 49.6, 1.7, 2.1) + oval(64, 49.6, 1.7, 2.1), c.nostril, 1, undefined, 'nostril')
      + eyes(p, { ...c, gaze: q.gaze, mouth: q.mouth || SHUT }) + (q.mouth ? p('M45.6 58.2Q50 54.8 54.4 58.2Q53 60.2 50 60.2Q47 60.2 45.6 58.2Z', 'cheek') : '');
  }
  const scarf = (p, c, turn) => g(`rotate(${-turn} 60 66)`, p('M56 66L64 64.6L67.4 79.4L57.6 80.6Z', shadeOf(c.accent)) + p('M56 66L62.6 65L65.6 78.4L57.4 79.4Z', c.accent)) + p('M36 59.4Q50 70 64 59.4L65.6 65.6Q50 76.4 34.4 65.6Z', shadeOf(c.accent)) + p('M36 59.4Q50 70 64 59.4L65.2 63.8Q50 74 34.8 63.8Z', c.accent, 1, undefined, 'scarf');
  /* 大きい形。pose は DONKEY_POSE の名前 */
  function donkey(pose) {
    if (!Object.hasOwn(DONKEY_POSE, pose)) return '';
    const q = DONKEY_POSE[pose], c = DONKEY, p = furry, k = 0.86, t = q.lean * Math.PI / 180, at = (x, y) => [n2(50 + (x - 50) * Math.cos(t) - (y - 77) * Math.sin(t)), n2(77 + (x - 50) * Math.sin(t) + (y - 77) * Math.cos(t))];
    const leg = (a, [x, y], out) => p(bar(a[0], a[1], x, y, 6.4), c.fur, 1, undefined, 'leg') + p(oval(n2(x + out), n2(y + 0.6), 5.4, 2.3), c.hair, 1, undefined, 'foot');
    const tail = (x1, y1, [x2, y2]) => p(arm(x1, y1, n2((x1 + x2) / 2), n2(Math.max(y1, y2) + 1), x2, y2, 3), 'coat-shade') + p(oval(x2, y2 - 1, 3.6, 4.6), c.hair, 1, undefined, 'tail');
    const head = g(`rotate(${q.tilt} 50 60)`, donkeyHead(p, c, q));
    let body;
    if (q.legs === 4) {   /* 四足：頭は正面のまま、胴を右の奥へ横に伸ばす */
      const trunk = 'M36 60H80Q90 60 90 69Q90 77.4 81 77.4H42Q34 77.4 34 69Z';
      body = g('translate(-9 0)', tail(88, 66, [98, 74]) + [[44, 0], [54, 0], [76, 0], [85, 0]].map(([x]) => leg([x, 74], [x, 82.2], -0.8)).join('') + padded(p, trunk, c.fur, 1, [50, 60], 0.95, 'body') + p('M42 77.4Q46 72 62 72T82 77.4Z', c.muzzle, 1, undefined, 'belly') + scarf(p, c, 0) + head);
    } else {
      const legs = q.feet.map((f, i) => leg(at([44, 56][i], 75), f, i || pose === 'walk' ? 1.2 : -1.2)).join('');
      body = tail(...at(q.back[0] > 50 ? 60 : 40, 72), q.back) + legs + g(`rotate(${q.lean} 50 77)`, padded(p, PLUMP, c.fur, 1, [40, 58], 0.95, 'body') + p(oval(50, 72.4, 10.6, 5), c.muzzle, 1, undefined, 'belly') + scarf(p, c, q.tail) + head) + reach(p, c, at(36.4, 68), q.left) + reach(p, c, at(63.6, 68), q.right);
    }
    const ground = q.perch ? p(oval(50, 102.4, 46, 3.2), 'shadow', 0.7) + `<g data-part="perch">${PERCH[q.perch](p)}</g>` : '';
    return svg('pl-scene-pic', '-10 -14 120 120', p(box(-6, 0, 112, 98, 20), 'bg-cream') + ground + g(`translate(${n2(50 - 50 * k)} ${n2(LINE - 85 * k)}) scale(${k})`, p(oval(50, 85, pose === 'four' ? 30 : 19, 2.4), 'shadow') + body), c.name).replace('<svg ', `<svg data-guide="${pose}" `);
  }
  /* 顔。ears 左右の耳の [曲がり, 先]／look 瞳のずれ／pupil 瞳の大きさ／lid まぶたの下りる深さ（白目の高さに対する割合）／tear 目にたまる涙／mouth 口 */
  const FACE = {
    normal: { ears: [[[27, 2], [6, 6]], [[74, -2], [97, 15]]], look: [1.1, 0.6], pupil: [5.8, 8], mouth: 'M42.6 90Q50 97.4 57.4 90Q50 93.2 42.6 90Z' },
    talk: { ears: [[[31, 6], [15, 2]], [[76, 4], [97, 27]]], look: [1.1, -0.6], pupil: [5.8, 8], mouth: 'M39.6 87.6Q50 90.4 60.4 87.6Q61 99.4 50 99.4Q39 99.4 39.6 87.6Z', tongue: 'M43 96.4Q50 91.4 57 96.4Q55 99.4 50 99.4Q45 99.4 43 96.4Z' },
    sleepy: { ears: [[[20, 0], [1.6, 31]], [[80, 0], [98.4, 33]]], look: [0.6, 4.4], pupil: [5.8, 7.6], lid: 0.42, mouth: 'M45 91.4Q50 94.6 55 91.4Q50 92.8 45 91.4Z' },
    teary: { ears: [[[18, 4], [1.6, 40]], [[82, 4], [98.4, 40]]], look: [1.4, 0.4], pupil: [7.8, 10.8], tear: true, mouth: 'M43.4 95.4Q50 88 56.6 95.4Q50 92 43.4 95.4Z' },
  };
  /* 色比べ（見本だけで使う）。毛の灰色は hair-4 に重ねる ink の濃さ、背景は青と、その上に重ねる ink の濃さ。「今」は上の定義そのもの */
  const TONES = {
    fur: { 薄: 0.2, 今: GREY.coat, 濃: 0.48 },
    ground: { 淡: ['blue-base', 0], 今: [DONKEY.ground, 0], 濃: ['blue-deep', 0.4] },
  };
  /* fine=false は 16px・32px 用で、つぶれる口・頬・光の点を省く。色はどちらも従来の29色だけで、陰影は付けない */
  function donkeyFace(name = 'normal', fine = false, coat = '今', blue = '今') {
    if (!Object.hasOwn(FACE, name) || !Object.hasOwn(TONES.fur, coat) || !Object.hasOwn(TONES.ground, blue)) return '';
    const [ground, night] = TONES.ground[blue], p = (d, color, o = 1, first, part) => (color === 'coat' ? vivid(d, 'hair-4', o, first, part) + vivid(d, 'ink', TONES.fur[coat] * o) : furry(d, color, o, first, part));
    const c = DONKEY, q = FACE[name], rx = 11.6, ry = 15.8, Y = 60;
    const ear = (x, e) => p(leaf([x, 48], e, 17), c.fur, 1, undefined, 'ear') + p(leaf([x, 48], e, 9, 0.12, 0.92), c.inner, 1, undefined, 'inner');
    const eye = (x) => {
      const s = x < 50 ? 1 : -1, X = n2(x + s * q.look[0]), V = n2(Y + q.look[1]), [w, h] = q.pupil, ly = n2(Y - ry + 2 * ry * (q.lid || 0)), lw = n2((rx + 0.7) * Math.sqrt(1 - ((ly - Y) / (ry + 0.7)) ** 2));
      return p(oval(x, Y, rx, ry), 'eye-white', 1, undefined, 'eye') + p(oval(X, V, w, h), 'ink', 1, undefined, 'pupil')
        + (fine ? p(oval(n2(X - w * 0.32), n2(V - h * 0.42), n2(w * 0.32), n2(h * 0.27)), 'eye-white', 1, undefined, 'light') : '')
        + (q.tear ? p(`M${n2(x - rx * 0.86)} ${n2(Y + ry * 0.51)}Q${x} ${n2(Y + ry * 0.86)} ${n2(x + rx * 0.86)} ${n2(Y + ry * 0.51)}A${rx} ${ry} 0 0 1 ${n2(x - rx * 0.86)} ${n2(Y + ry * 0.51)}Z`, 'blue-light', 1, undefined, 'tear') : '')
        + (q.lid ? p(`M${n2(x - lw)} ${ly}A${rx + 0.7} ${ry + 0.7} 0 0 1 ${n2(x + lw)} ${ly}Q${x} ${n2(ly + 6)} ${n2(x - lw)} ${ly}Z`, c.lid, 1, undefined, 'lid') : '');
    };
    return svg('pl-guide-face', '0 0 100 100', p(box(0, 0, 100, 100, 22), ground, 1, undefined, 'ground') + (night ? p(box(0, 0, 100, 100, 22), 'ink', night) : '') + ear(33, q.ears[0]) + ear(67, q.ears[1]) + p(oval(50, 76, 46.4, 42.4), c.fur, 1, undefined, 'head')
      + g('translate(7.5 13) scale(0.85)', p('M35.6 37Q33 21 44 21.6Q48 13 56 17.6Q67.6 19.4 64.4 36Q61 45.4 51.6 47Q54 41.4 49.6 40.6Q44.6 45.4 39 43.6Q41.4 40.4 35.6 37Z', c.hair, 1, undefined, 'mane'))
      + p('M13 89Q15 75 50 75T87 89Q86 100 74 100H26Q14 100 13 89Z', c.muzzle, 1, undefined, 'muzzle') + p(oval(31, 84.6, 2.9, 3.6) + oval(69, 84.6, 2.9, 3.6), c.nostril, 1, undefined, 'nostril')
      + eye(33) + eye(67) + (fine ? p(oval(13.4, 77, 5, 3.6) + oval(86.6, 77, 5, 3.6), 'cheek', 0.7) + p(q.mouth, 'ink', 1, undefined, 'mouth') + (q.tongue ? p(q.tongue, 'cheek') : '') : ''));
  }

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

  const api = { character, scene, face, silhouette, shelf, cast: Object.keys(CAST), CAST, POSE, SHADE, GAZE, EYELID, LAYERS, SIZE, FIGURE, donkey, donkeyFace, DONKEY, DONKEY_POSE, FACE, TONES };
  root.PastelFigure = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
