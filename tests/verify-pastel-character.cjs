#!/usr/bin/env node
/**
 * verify-pastel-character.cjs — PasteL のキャラ（キュー #852）の決めごと。DOM も通信も使わない。
 *   1. 色：定義は css/tokens.css の --pastel-fig-* だけ（下の PALETTE と完全に一致）。描いた SVG・JS・画面の CSS に、範囲外の色・線・グラデーションが無い
 *   2. 段階：レイヤーは共通の規則どおりに増え、頭と足の位置は全員・全段階（2〜5）で同じ
 *   3. 14体：全員そろい、組み合わせが重ならない。書いた人の分からない文書は書物の形。水位・影・未出会いのシルエット・顔・棚の絵が規則どおり
 *   4. 鍵は索引の著者名（author_ja）。段階の判定をここで作り直していない
 *   5. 案内役「おしゃべりロバ」（#861）：14体とは別枠。同じ43色（小さい形は29色）、差し色は青1つ、姿3つと表情4つ
 * 実行：node tests/verify-pastel-character.cjs（npm run test:pastel に含む）
 */
'use strict';
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '..', 'public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
const mod = (f) => { const m = { exports: {} }; new Function('module', read(f))(m); return m.exports; };
/* 仕様（#852 デザインシステム）の一覧 */
const PALETTE = Object.fromEntries(`skin-1 #FFD9B3 skin-2 #F0B27A skin-3 #C47F4A hair-1 #4A2C14 hair-2 #8A5A33 hair-3 #D9B36A hair-4 #EDE6DA blue-light #A8DCFF blue-base #38A3F5 blue-deep #1463C7 accent-terracotta #F0562B accent-sage #3FA34D accent-ochre #F2B705 accent-lavender #7C5CFC accent-teal #00A99D accent-rose #F04E8C accent-taupe #C47B3A accent-slate #3D6FD1 sand-light #FFE3A3 sand-base #F7BC4F sand-deep #D98A1F bg-circle #DFF2FF shadow #A9C6DE ink #1E2A30 eye-white #FFFFFF cheek #FF9E8F paper #FFF3D6 wood #9C6642 encounter #9FB8CC bg-cream #FFF6E8 skin-1-shade #F2BE8F skin-2-shade #D98F52 skin-3-shade #A05F33 paper-shade #F0D9A8 wood-shade #7A4A2A accent-terracotta-shade #C93E1B accent-sage-shade #2C7A38 accent-ochre-shade #C98F02 accent-lavender-shade #5A3ED6 accent-teal-shade #007F76 accent-rose-shade #C9336E accent-taupe-shade #9A5C26 accent-slate-shade #2A529E`.split(/\s+/).reduce((l, x, i) => (i % 2 ? l[l.length - 1].push(x) : l.push([x]), l), []));
let ng = 0;
const check = (n, ok, d) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && d ? '  — ' + d : ''}`); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const F = mod('app/pastel/pastel-figure.js'), src = read('app/pastel/pastel-figure.js');
const defs = [...read('css/tokens.css').matchAll(/--pastel-fig-([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]);
check(`色の定義（${defs.length}色）が仕様の一覧と完全に一致する`, eq(defs, Object.entries(PALETTE)), JSON.stringify(defs.filter(([k, v]) => PALETTE[k] !== v)));

/* 色値の抜き出し：#RRGGBB、rgb()・hsl() などの関数、fill・stroke・color・background に書いた色名 */
const NAMED = /(?:fill|stroke|color|background|stop-color)\s*[=:]\s*["']?\s*(?!none\b|var\b|inherit\b|currentColor\b|transparent\b)([a-z]{3,})\b(?!\()/gi;
const literals = (s) => [...s.matchAll(/(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b(?!["']?\))|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/gi)].map((m) => m[0]).concat([...s.matchAll(NAMED)].map((m) => m[1]));
const noComment = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
check('検査そのもの：色値・色名を見つけられる', eq(literals('fill="#ABCDEF" a{color:rgb(1,2,3)} fill="red"'), ['#ABCDEF', 'rgb(', 'red']));
const code = noComment(src), style = noComment(/<style>([\s\S]*?)<\/style>/.exec(read('pastel-page.html'))[1]);
const css = style.split('}').filter((r) => /\.pl-(char|figure|shelf|guide|icon|tab)/.test(r)).join('}');
check('キャラの JS と、キャラの CSS に、色値を直接書いていない', css.includes('.pl-char') && !literals(code).length && !literals(css).length, literals(code).concat(literals(css)).join(' '));

const svgs = F.cast.flatMap((name) => [1, 2, 3, 4, 5].map((stage) => ({ name, stage, svg: F.character(name, stage) })));
const live = F.cast.flatMap((name) => [1, 2, 3, 4, 5].flatMap((stage) => [0.004, 0.4, 1].map((ratio) => F.character(name, stage, { ratio, near: true }))));
const others = F.cast.flatMap((n) => [F.face(n), F.silhouette(n)]);
const big = F.cast.flatMap((name) => [1, 2, 3, 4, 5].map((stage) => ({ name, stage, svg: F.scene(name, stage) })));
/* 案内役のロバ（#861）。色・線の検査は、下の一覧に足して14体と同じものを通す */
const guide = ['stand', 'walk', 'talk', 'four'].map((k) => F.donkey(k)), guideFace = F.donkeyFace(), faces = Object.keys(F.FACE).map((k) => F.donkeyFace(k, true));
/* 色比べの9組み合わせ（灰色3段階×背景の青3段階）。大きい顔と小さい形 */
const toned = Object.keys(F.TONES.fur).flatMap((a) => Object.keys(F.TONES.ground).map((b) => ({ a, b, svg: F.donkeyFace('normal', true, a, b), small: F.donkeyFace('normal', false, a, b) })));
others.push(guideFace, ...faces, ...toned.flatMap((t) => [t.svg, t.small]));
const used = {};
for (const svg of svgs.map((s) => s.svg).concat(live, others, big.map((s) => s.svg))) for (const m of svg.matchAll(/fill="([^"]*)"/g)) used[m[1]] = (used[m[1]] || 0) + 1;
const nameOf = (v) => (/^var\(--pastel-fig-([\w-]+)\)$/.exec(v) || [])[1];
const outside = Object.keys(used).filter((v) => !PALETTE[nameOf(v)]);
check(`描いた SVG の色がすべて一覧にある（範囲外 ${outside.length}件）`, Object.keys(used).length > 0 && !outside.length, outside.join(' '));
check('どの面にも色の指定がある（指定が無いと黒になる）', svgs.map((s) => s.svg).concat(live, others, big.map((s) => s.svg)).every((svg) => (svg.match(/<path/g) || []).length === (svg.match(/fill="var/g) || []).length));
check('線・グラデーション・文字・画像を使わない', svgs.map((s) => s.svg).concat(live, others, big.map((s) => s.svg)).every((svg) => !/stroke|gradient|filter|<text|<image|<line|style=/i.test(svg)));
const layer = (svg, n) => svg.split('<g class="pf-').find((x) => x.startsWith(n + '">')) || '';   /* そのレイヤーの始まりから、次のレイヤーの始まりまで */
const isScroll = (name) => F.CAST[name].body !== 'head', count = (svg, part) => (svg.match(new RegExp(`data-part="${part}"`, 'g')) || []).length;
check('髪（巻物は手と足）の色は、段階2から必ず出る（面が抜け落ちていない）', svgs.every(({ name, svg, stage }) => stage === 1 || layer(svg, isScroll(name) ? 'base' : 'face').includes(`--pastel-fig-${F.CAST[name].hair})`)));
check('巻物5体は、どの段階・どちらの形でも、軸の断面の丸4つと棒2本がある。人には無い', svgs.concat(big).every(({ name, svg }) => count(svg, 'roller') === (isScroll(name) ? 4 : 0) && count(svg, 'rod') === (isScroll(name) ? 2 : 0)) && F.cast.every((n) => count(F.face(n), 'roller') === (isScroll(n) ? 4 : 0)));
const woods = (svg, part) => [...svg.matchAll(new RegExp(`data-part="${part}"[^>]*fill="var\\(--pastel-fig-([\\w-]+)\\)"`, 'g'))].map((m) => m[1]);
check('巻き軸は木の色で、出会いの段階だけ色を落とす', svgs.concat(big).filter((s) => isScroll(s.name)).every(({ svg, stage }) => ['roller', 'rod'].every((k) => woods(svg, k).length && woods(svg, k).every((c) => c === (stage === 1 ? 'encounter' : 'wood')))));
check('大きい形の巻物は、どの段階にも文字の行がある。行はクレメンス第二が一番多い', (() => { const n = (name, stage) => ((/data-part="row"[^>]* d="([^"]*)"/.exec(F.scene(name, stage)) || ['', ''])[1].match(/M/g) || []).length; return [1, 2, 3, 4, 5].every((s) => F.cast.filter(isScroll).every((name) => n(name, s) >= (s < 3 ? 3 : 4) && (name === 'クレメンス第二（匿名）' || n(name, s) < n('クレメンス第二（匿名）', s)))); })());
const tones = (svg) => [...new Set([...svg.matchAll(/--pastel-fig-([\w-]+)\)/g)].map((m) => m[1]))];
const SMALL29 = Object.keys(PALETTE).slice(0, 29);
check('小さい形は、陰影とクリームを除いた従来の29色だけ', SMALL29[28] === 'encounter' && svgs.map((s) => s.svg).concat(live, others).every((svg) => tones(svg).every((k) => SMALL29.includes(k))));
const accents = (svg) => [...new Set([...svg.matchAll(/--pastel-fig-(accent-[\w]+)/g)].map((m) => m[1]))];
check('差し色は1人1色。出会いの段階では出さない。砂色はヨセフスだけで、ヨセフスは教父の差し色を使わない', svgs.every(({ name, svg, stage }) => accents(svg).length === (stage === 1 || name === 'ヨセフス' ? 0 : 1) && /fig-sand/.test(svg) === (name === 'ヨセフス' && stage > 1)));

const layers = (svg) => [...svg.matchAll(/class="pf-(\w+)"/g)].map((m) => m[1]);
check('レイヤーは共通の規則（LAYERS）どおりに出る', svgs.every(({ svg, stage }) => eq(layers(svg).filter((l) => l !== 'water'), F.LAYERS.filter((l) => stage >= l.from && l.name !== 'water').map((l) => l.name))));
check('持ち物は10%から、衣装の細部は40%から、背景と棚の本は80%から', eq(['item', 'detail', 'ground', 'land', 'books'].map((n) => F.LAYERS.find((l) => l.name === n).from), [2, 3, 4, 4, 4]));
check('5段階がすべて違う形。読み上げの名前は著者名', F.cast.every((n) => new Set(svgs.filter((s) => s.name === n).map((s) => s.svg)).size === 5) && svgs.every((s) => s.svg.includes(`role="img" aria-label="${s.name}"`)));
/* 仕様H：大きさ・ポーズ・場面・輪 */
const scaleOf = (svg) => { const body = svg.slice(0, svg.indexOf('class="pf-shadow"')), m = /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)"[^>]*><g $/.exec(body); return m ? { k: +m[3], x: +m[1] + 50 * m[3], y: +m[2] + 85 * m[3] } : { k: 1, x: 50, y: 85 }; };
check('姿の大きさは、出会い70%・10%85%・40%から100%。縮めても足元（50, 85）は動かない', eq(F.SIZE.slice(1), [0.7, 0.85, 1, 1, 1]) && svgs.every(({ svg, stage }) => { const q = scaleOf(svg); return q.k === F.SIZE[stage] && Math.abs(q.x - 50) < 0.02 && Math.abs(q.y - 85) < 0.02; }));
const shape = (name, stage, l) => layer(F.character(name, stage), l).replace(/ opacity="[^"]*"/g, '');
check('姿は 40% で変わる（10% とは体の形が違う）。40% と 80% は同じポーズ。100% は、人は同じポーズ、巻物は大きく開く', F.cast.every((n) => shape(n, 2, 'base') !== shape(n, 3, 'base') && ['base', 'face', 'item'].every((l) => l === 'item' && isScroll(n) || shape(n, 3, l) === shape(n, 4, l)) && (shape(n, 4, 'base') === shape(n, 5, 'base')) !== isScroll(n)));
check('巻物は、出会いは閉じかけ、10% は少し開き、40% で開ききり、100% で横に大きく開く', F.cast.filter(isScroll).every((n) => { const box = (s) => { const svg = F.character(n, s), y = [...svg.matchAll(/data-part="roller"[^>]* d="M([\d.-]+) ([\d.-]+)a/g)].map((m) => [+m[1], +m[2]]); return [y[1][0] - y[0][0], y[2][1] - y[0][1]]; }, b = [1, 2, 3, 4, 5].map(box); return b[0][1] < b[1][1] && b[1][1] < b[2][1] && b[2][1] === b[4][1] && b[0][0] === b[3][0] && b[4][0] > b[3][0] + 8; }));
check('背景は 80% で円から場面いっぱいに広がり、差し色の輪は 100% だけ', svgs.every(({ svg, stage }) => /pf-land/.test(svg) === (stage >= 4) && /pf-rim/.test(svg) === (stage === 5)));

check('髪色・衣の主色・差し色の組み合わせが、ほかの人と重ならない', new Set(Object.values(F.CAST).map((c) => [c.hair, c.cloth, c.accent].join())).size === F.cast.length);
check('視線（front・side・down）と目の開き方（open・half）は著者の定義にあり、組み合わせごとに目だけが変わる', (() => {
  const looks = ['front', 'side', 'down'].flatMap((gaze) => ['open', 'half'].map((eyelid) => F.character(F.cast[0], 2, { look: { gaze, eyelid } })));
  const rest = (svg) => svg.replace(/<path data-part="(?:pupil|light|lid)"[^>]*>/g, '');
  return eq(Object.keys(F.GAZE), ['front', 'side', 'down']) && eq(Object.keys(F.EYELID), ['open', 'half']) && Object.values(F.CAST).every((c) => c.gaze in F.GAZE && c.eyelid in F.EYELID)
    && new Set(looks).size === 6 && new Set(looks.map(rest)).size === 1 && looks.every((svg) => [...svg.matchAll(/fill="([^"]*)"/g)].every((m) => PALETTE[nameOf(m[1])]));
})());

/* 14体と、割合の見せ方 */
check('書いた人の分からない文書（ディダケー・手紙・殉教録・クレメンス第二・バルナバ）だけが、巻物の形', eq(F.cast.filter((n) => F.CAST[n].body !== 'head').sort(), ['ディダケー（匿名）', 'ディオグネトスへの手紙（匿名）', 'ポリュカルポス殉教録（匿名）', 'クレメンス第二（匿名）', 'バルナバ（帰属）'].sort()));
check('持ち物は1つ。2つ目を持てるのは100%だけ', Object.values(F.CAST).every((c) => typeof c.item === 'string') && F.LAYERS.find((l) => l.name === 'extra').from === 5);
const water = (r) => { const g = layer(F.character('オリゲネス', 2, { ratio: r }), 'water'), m = /data-part="water"[^>]* d="M[\d.]+ ([\d.]+)A[^>]*opacity="([\d.]+)"/.exec(g); return [(97 - m[1]) / 94, +m[2]]; };
check('背景の円の水位は、割合の平方根（10%で約3割、40%で約6割、80%で約9割）。色も同じ曲線で濃くなる', [[0.1, 0.32], [0.4, 0.63], [0.8, 0.89]].every(([r, want]) => Math.abs(water(r)[0] - want) < 0.01 && Math.abs(water(r)[1] - (0.25 + 0.45 * Math.sqrt(r))) < 0.01));
const next = (svg) => [...svg.matchAll(/class="pf-(\w+) is-next" opacity="([\d.]+)"/g)];
const ghosts = (n, s) => { const l = F.LAYERS.filter((x) => x.from === s + 1 && !F.FIGURE.includes(x.name)).map((x) => x.name); return s < 5 && (s < 3 || (s === 4 && isScroll(n))) ? [...l, 'next'] : l; };
check('次の段階の影：近いときだけ、次の姿（大きさ・ポーズ・開き方が変わる段階）と、次に出る場面・輪を、濃さ25%で重ねる', F.cast.every((n) => [1, 2, 3, 4, 5].every((s) => { const near = next(F.character(n, s, { near: true })); return !next(F.character(n, s)).length && eq(near.map((m) => m[1]), ghosts(n, s)) && near.every((m) => m[2] === '0.25'); })));
check('まだ出会っていない人の影は、1色だけで、顔・持ち物・名前が無い', F.cast.every((n) => { const s = F.silhouette(n); return s && new Set([...s.matchAll(/fill="([^"]*)"/g)].map((m) => m[1])).size === 1 && !s.includes(n) && !/data-part|aria-label/.test(s); }));
check('顔（声の列）は、読み上げの名前を持たない（名前はボタンに付く）', F.cast.every((n) => F.face(n).includes('aria-hidden="true"') && F.face(n).includes('data-part="eye"')));
const spines = (svg, cls) => ((new RegExp(`class="${cls}" d="([^"]*)"`).exec(svg) || ['', ''])[1].match(/M/g) || []).length;
check('棚の背は、出会った抜粋の数だけ立つ。母数が大きくても棚板に収まる。次の1冊は近いときだけ1つ', [[1, 1], [3, 32], [124, 124], [40, 320], [320, 320]].every(([g, t]) => { const s = F.shelf(g, t, true), xs = [...s.matchAll(/M([\d.]+) [\d.]+h([\d.]+)v/g)].map((m) => +m[1] + +m[2]); return spines(s, 'is-got') === g && spines(s, 'is-rest') === t - g && spines(s, 'is-next') === (g < t ? 1 : 0) && Math.max(...xs) <= 238 && !spines(F.shelf(g, t), 'is-next'); }));
check('文書が満ちると、背の色がはっきりする', /class="is-got"[^>]*opacity="1"/.test(F.shelf(6, 6)) && !/class="is-got"[^>]*opacity="1"/.test(F.shelf(5, 6)));

/* 大きい形（仕様F） */
const attr = (svg, k) => (new RegExp(`${k}="([^"]*)"`).exec(svg) || [])[1];
check('大きい形：14体すべてに別々のポーズが1つずつあり、40%から取る。出会いと10%は静かな立ち姿で、足場も背景も無い。持ち物は10%から', new Set(Object.values(F.CAST).map((c) => c.pose)).size === 14 && big.every(({ name, stage, svg }) => attr(svg, 'data-pose') === (stage < 3 ? 'calm' : F.CAST[name].pose) && F.CAST[name].pose in F.POSE && svg.includes('data-part="perch"') === (stage >= 3) && svg.includes('data-part="hold"') === (stage > 1) && (stage >= 3 || !/pf-(ground|land|books|rim)|bg-cream/.test(svg))));
check('大きい形：段階の規則は同じ（土地と棚は80%から、縁取りは100%だけ）。5段階がすべて違う', big.every(({ stage, svg }) => /pf-land/.test(svg) === (stage >= 4) && /pf-rim/.test(svg) === (stage === 5)) && F.cast.every((n) => new Set(big.filter((s) => s.name === n).map((s) => s.svg)).size === 5));
const STEP = { 'skin-1': 'skin-1-shade', 'skin-2': 'skin-2-shade', 'skin-3': 'skin-3-shade', paper: 'paper-shade', wood: 'wood-shade', 'hair-4': 'hair-3', 'hair-3': 'hair-2', 'hair-2': 'hair-1', 'blue-light': 'blue-base', 'blue-base': 'blue-deep', 'sand-light': 'sand-base', 'sand-base': 'sand-deep' };
check('陰影は2段階まで：基調色ごとに陰影は1色で、陰影専用の色にさらに陰影は無い。使う差し色の陰影は、その人の差し色のものだけ', eq(F.SHADE, STEP) && Object.values(F.SHADE).every((v) => !/-shade$/.test(v) || !(v in F.SHADE)) && big.every(({ name, svg }) => tones(svg).filter((k) => /^accent/.test(k)).every((k) => [F.CAST[name].accent, F.CAST[name].accent + '-shade'].includes(k))));
check('大きい形の陰影：10%からは肌か紙の陰影が必ずあり、出会いの段階は shadow を陰影に使い、本来の色を出さない', big.every(({ svg, stage }) => (stage > 1 ? /(skin-\d|paper)-shade/.test(svg) : tones(svg).every((k) => ['bg-circle', 'encounter', 'shadow', 'ink', 'eye-white'].includes(k)) && tones(svg).includes('shadow'))));

const ix = JSON.parse(read('assets/data/pastel/index.json'));
const authors = new Set(Object.values(ix.docs).map((d) => d.author_ja));
check('鍵は索引の著者名。知らない名前・範囲外の段階では何も描かない', authors.size === 14 && F.cast.length === 14 && F.cast.every((n) => authors.has(n)) && !F.character('だれか', 3) && !F.character(F.cast[0], 0) && !F.character(F.cast[0], 6));
check('段階の境目の判定を、キャラの側に書いていない', !/progress|stageOf|representative|>=\s*0\.\d|\* 100/.test(code));
/* 案内役「おしゃべりロバ」（#861） */
const parts = (svg, k) => (svg.match(new RegExp(`data-part="${k}"`, 'g')) || []).length, donkeys = [...guide, guideFace, ...faces], guideTones = [...new Set(donkeys.flatMap(tones))].sort();
check(`ロバ：使う色がすべて43色の範囲内（${guideTones.length}色、範囲外 ${guideTones.filter((k) => !PALETTE[k]).length}件）。どの面にも色があり、線・グラデーション・文字を使わない`, donkeys.every((svg) => svg && tones(svg).every((k) => PALETTE[k]) && (svg.match(/<path/g) || []).length === (svg.match(/fill="var\(--pastel-fig-[\w-]+\)"/g) || []).length && !/stroke|gradient|filter|<text|<image|<line|style=/i.test(svg)));
check('ロバ：顔（小さい形と表情）は従来の29色だけで、陰影が無い', [guideFace, ...faces].every((svg) => tones(svg).every((k) => SMALL29.includes(k)) && !tones(svg).includes('shadow')));
check('ロバ：差し色は青1つ（blue-base と、その陰影）で、人の差し色と砂色は使わない。顔の背景は濃い青1色。水色は、うるんだ目の涙だけ', F.DONKEY.accent === 'blue-base' && guide.every((svg) => tones(svg).includes('blue-base')) && [guideFace, ...faces].every((svg) => tones(svg).includes('blue-deep') && !tones(svg).includes('blue-base')) && donkeys.every((svg) => !tones(svg).some((k) => /^(accent|sand)/.test(k)) && tones(svg).includes('blue-light') === (parts(svg, 'tear') > 0)));
check('ロバ：姿3つと四足の案がすべて違う形で、耳2つ・目2つ・口1つ。二足は脚2本と腕2本、四足は脚4本', new Set(guide).size === 4 && guide.every((s, i) => parts(s, 'ear') === 2 && parts(s, 'eye') === 2 && parts(s, 'mouth') === 1 && parts(s, 'leg') === (i === 3 ? 4 : 2) && parts(s, 'arm') === (i === 3 ? 0 : 2)));
check('ロバ：灰色は hair-4 に ink を重ねて作り（毛 33%、たてがみと蹄 82%）、茶色の色を1つも使わない。腹と鼻先は白っぽい', donkeys.every((svg) => !tones(svg).some((k) => /^(hair-[123]|skin-3|skin-\d-shade|accent-taupe)/.test(k)) && tones(svg).includes('hair-4') && /fill="var\(--pastel-fig-ink\)" opacity="0\.33"/.test(svg) && /opacity="0\.82"/.test(svg)) && [guide[0], guide[2], guide[3], guideFace, ...faces].every((svg) => !tones(svg).some((k) => /^wood/.test(k))) && guide.every((svg) => parts(svg, 'belly') === 1));
/* 耳：付け根→曲がり→先の曲線の長さ。幅は顔 17・全身 16 */
const earLen = (x, y, [b, t]) => { let l = 0, q = [x, y]; for (let i = 1; i <= 40; i++) { const u = i / 40, v = 1 - u, n = [0, 1].map((k) => v * v * [x, y][k] + 2 * u * v * b[k] + u * u * t[k]); l += Math.hypot(n[0] - q[0], n[1] - q[1]); q = n; } return l; };
const earFace = Object.values(F.FACE).flatMap((q) => q.ears.map((e, i) => earLen(i ? 67 : 33, 48, e) / 17)), earBody = Object.values(F.DONKEY_POSE).flatMap((q) => q.ears.map((e, i) => earLen(i ? 67 : 33, 17, e) / 16));
console.log(`      耳の長さ÷幅：顔 ${Math.min(...earFace).toFixed(2)}〜${Math.max(...earFace).toFixed(2)}、全身 ${Math.min(...earBody).toFixed(2)}〜${Math.max(...earBody).toFixed(2)}`);
check('ロバ：耳は細長く（長さが幅の2.6倍以上）、先が外へ倒れる。どの表情・姿でも同じ', earFace.concat(earBody).every((k) => k >= 2.6) && Object.values(F.FACE).every(({ ears: [l, r] }) => l[1][0] < 20 && r[1][0] > 80));
check('ロバ：小さい形に残すのは耳・目・たてがみ・鼻先と鼻孔・青い面だけ', ['ear', 'eye', 'pupil'].every((k) => parts(guideFace, k) === 2) && ['head', 'mane', 'muzzle', 'nostril', 'ground'].every((k) => parts(guideFace, k) === 1) && !parts(guideFace, 'mouth') && !parts(guideFace, 'light'));
check('ロバ：表情は通常・喋る・半開き・うるんだ目の4つ。替わるのは耳の曲がり・瞳・まぶた・涙・口だけで、頭・たてがみ・鼻先・白目は同じ。知らない表情は描かない', (() => {
  const same = (svg) => [...svg.matchAll(/data-part="(?:head|mane|muzzle|nostril|eye|ground)"[^>]*>/g)].map((m) => m[0]);
  return eq(Object.keys(F.FACE), ['normal', 'talk', 'sleepy', 'teary']) && new Set(faces).size === 4 && faces.every((x) => eq(same(x), same(faces[0])) && parts(x, 'mouth') === 1 && parts(x, 'light') === 2) && eq(faces.map((x) => parts(x, 'lid')), [0, 0, 2, 0]) && eq(faces.map((x) => parts(x, 'tear')), [0, 0, 0, 2]) && !F.donkeyFace('だれか');
})());
check('ロバの色比べ：9組み合わせがすべて違い、「今×今」は今の版と完全に同じ。段階で変わるのは毛に重ねる ink の濃さと背景だけで、使う色は従来の29色', (() => {
  const { fur, ground } = F.TONES, plain = (t, k) => t[k].replace(new RegExp(`(fill="var\\(--pastel-fig-ink\\)" opacity=")${fur[t.a]}"`, 'g'), '$1毛"').replace(/<path data-part="ground"[^>]*>(<\/path>)?/, '').replace(ground[t.b][1] ? new RegExp(`<path[^>]*opacity="${ground[t.b][1]}"[^>]*>(<\\/path>)?`) : /$^/, '');
  const now = toned.find((t) => t.a === '今' && t.b === '今'), [x, y, z] = Object.values(fur);
  return toned.length === 9 && ['svg', 'small'].every((k) => new Set(toned.map((t) => t[k])).size === 9 && new Set(toned.map((t) => plain(t, k))).size === 1 && toned.every((t) => tones(t[k]).every((c) => SMALL29.includes(c)))) && now.svg === faces[0] && now.small === guideFace && y - x >= 0.1 && z - y >= 0.1 && !F.donkeyFace('normal', true, 'ほか');
})());
check('ロバ：14体に混ざらず（段階を持たない）、知らない姿では何も描かない', !F.cast.includes(F.DONKEY.name) && !F.character(F.DONKEY.name, 3) && !F.donkey('だれか') && F.donkey('stand').includes(`role="img" aria-label="${F.DONKEY.name}"`));
console.log('ロバが使った色：' + guideTones.map((k) => `${k} ${PALETTE[k]}`).join('、'));
console.log('使った色：' + Object.entries(used).map(([v]) => `${nameOf(v)} ${PALETTE[nameOf(v)]}`).sort().join('、'));
console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
process.exit(ng ? 1 : 0);
