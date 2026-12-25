#!/usr/bin/env node
/**
 * verify-pastel-character.cjs — PasteL のキャラ（キュー #852）の決めごと。DOM も通信も使わない。
 *   1. 色：定義は css/tokens.css の --pastel-fig-* だけ（下の PALETTE と完全に一致）。描いた SVG・JS・画面の CSS に、範囲外の色・線・グラデーションが無い
 *   2. 段階：レイヤーは共通の規則どおりに増え、頭と足の位置は全員・全段階（2〜5）で同じ
 *   3. 鍵は索引の著者名（author_ja）。段階の判定をここで作り直していない
 * 実行：node tests/verify-pastel-character.cjs（npm run test:pastel に含む）
 */
'use strict';
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '..', 'public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
const mod = (f) => { const m = { exports: {} }; new Function('module', read(f))(m); return m.exports; };
/* 仕様（#852 デザインシステム）の一覧 */
const PALETTE = Object.fromEntries(`skin-1 #FFD9B3 skin-2 #F0B27A skin-3 #C47F4A hair-1 #4A2C14 hair-2 #8A5A33 hair-3 #D9B36A hair-4 #EDE6DA blue-light #A8DCFF blue-base #38A3F5 blue-deep #1463C7 accent-terracotta #F0562B accent-sage #3FA34D accent-ochre #F2B705 accent-lavender #7C5CFC accent-teal #00A99D accent-rose #F04E8C accent-taupe #C47B3A accent-slate #3D6FD1 sand-light #FFE3A3 sand-base #F7BC4F sand-deep #D98A1F bg-circle #DFF2FF shadow #A9C6DE ink #1E2A30 eye-white #FFFFFF cheek #FF9E8F paper #FFF3D6 wood #9C6642 encounter #9FB8CC`.split(/\s+/).reduce((l, x, i) => (i % 2 ? l[l.length - 1].push(x) : l.push([x]), l), []));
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
const css = style.split('}').filter((r) => /\.pl-(char|figure|shelf)/.test(r)).join('}');
check('キャラの JS と、キャラの CSS に、色値を直接書いていない', css.includes('.pl-char') && !literals(code).length && !literals(css).length, literals(code).concat(literals(css)).join(' '));

const svgs = F.cast.flatMap((name) => [1, 2, 3, 4, 5].map((stage) => ({ name, stage, svg: F.character(name, stage) })));
const used = {};
for (const { svg } of svgs) for (const m of svg.matchAll(/fill="([^"]*)"/g)) used[m[1]] = (used[m[1]] || 0) + 1;
const nameOf = (v) => (/^var\(--pastel-fig-([\w-]+)\)$/.exec(v) || [])[1];
const outside = Object.keys(used).filter((v) => !PALETTE[nameOf(v)]);
check(`描いた SVG の色がすべて一覧にある（範囲外 ${outside.length}件）`, Object.keys(used).length > 0 && !outside.length, outside.join(' '));
check('どの面にも色の指定がある（指定が無いと黒になる）', svgs.every(({ svg }) => (svg.match(/<path/g) || []).length === (svg.match(/fill="var/g) || []).length));
check('線・グラデーション・文字・画像を使わない', svgs.every(({ svg }) => !/stroke|gradient|filter|<text|<image|<line|style=/i.test(svg)));
check('髪の色は、段階2から必ず出る（面が抜け落ちていない）', svgs.every(({ svg, stage }) => /--pastel-fig-hair-[12]\b/.test(svg) === (stage > 1)));
const accents = (svg) => [...new Set([...svg.matchAll(/--pastel-fig-(accent-[\w]+)/g)].map((m) => m[1]))];
check('差し色は1人1色。出会いの段階では出さない', svgs.every(({ svg, stage }) => accents(svg).length === (stage === 1 ? 0 : 1)));

const layers = (svg) => [...svg.matchAll(/class="pf-(\w+)"/g)].map((m) => m[1]);
check('レイヤーは共通の規則（LAYERS）どおりに出る', svgs.every(({ svg, stage }) => eq(layers(svg), F.LAYERS.filter((l) => stage >= l.from).map((l) => l.name))));
check('持ち物は10%から、衣装の細部は40%から、背景と棚の本は80%から', eq(['item', 'detail', 'ground', 'land', 'books'].map((n) => F.LAYERS.find((l) => l.name === n).from), [2, 3, 4, 4, 4]));
check('5段階がすべて違う形。読み上げの名前は著者名', F.cast.every((n) => new Set(svgs.filter((s) => s.name === n).map((s) => s.svg)).size === 5) && svgs.every((s) => s.svg.includes(`role="img" aria-label="${s.name}"`)));
const layer = (svg, n) => new RegExp(`<g class="pf-${n}">(.*?)</g>`).exec(svg)[1];
check('頭・体・足の形と位置は、10%から100%まで同じ', F.cast.every((n) => ['base', 'face', 'shadow'].every((l) => new Set([2, 3, 4, 5].map((s) => layer(F.character(n, s), l))).size === 1)));

check('髪色・衣の主色・差し色の組み合わせが、ほかの人と重ならない', new Set(Object.values(F.CAST).map((c) => [c.hair, c.cloth, c.accent].join())).size === F.cast.length);
check('視線（front・side・down）と目の開き方（open・half）は著者の定義にあり、組み合わせごとに目だけが変わる', (() => {
  const looks = ['front', 'side', 'down'].flatMap((gaze) => ['open', 'half'].map((eyelid) => F.character(F.cast[0], 2, { gaze, eyelid })));
  const rest = (svg) => svg.replace(/<path data-part="(?:pupil|light|lid)"[^>]*>/g, '');
  return eq(Object.keys(F.GAZE), ['front', 'side', 'down']) && eq(Object.keys(F.EYELID), ['open', 'half']) && Object.values(F.CAST).every((c) => c.gaze in F.GAZE && c.eyelid in F.EYELID)
    && new Set(looks).size === 6 && new Set(looks.map(rest)).size === 1 && looks.every((svg) => [...svg.matchAll(/fill="([^"]*)"/g)].every((m) => PALETTE[nameOf(m[1])]));
})());

const ix = JSON.parse(read('assets/data/pastel/index.json'));
const authors = new Set(Object.values(ix.docs).map((d) => d.author_ja));
check('鍵は索引の著者名。知らない名前・範囲外の段階では何も描かない', authors.size === 14 && F.cast.every((n) => authors.has(n)) && !F.character('だれか', 3) && !F.character(F.cast[0], 0) && !F.character(F.cast[0], 6));
check('段階の境目の判定を、キャラの側に書いていない', !/progress|stageOf|>=\s*0\.\d|\* 100/.test(code));
console.log('使った色：' + Object.entries(used).map(([v]) => `${nameOf(v)} ${PALETTE[nameOf(v)]}`).sort().join('、'));
console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
process.exit(ng ? 1 : 0);
