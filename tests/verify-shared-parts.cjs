#!/usr/bin/env node
'use strict';
/**
 * verify-shared-parts.cjs — 4つの共通部品（入力欄・ボタン・カード・メニュー項目）の形を、画面側の CSS が上書きしていないこと（キュー #774）
 *
 *   node tests/verify-shared-parts.cjs
 *
 * 見ること：
 *   A  共通部品（.app-btn / .app-input / .app-card / .app-menu / .app-menu-item）の定義が components.css にあり、画面側に無い
 *   B  マークアップ（HTML と JS の中の class）で共通部品と一緒に付いている画面側のクラスについて、
 *      画面側の CSS が形の宣言（枠・角丸・地・影・文字の大きさ・太さ・書体・高さの下限）を持たない
 *   C  例外の一覧（理由つき）が実在の規則を指している（古い例外を残さない）
 * 静的な検査なので、JS が実行時に組み立てるクラス名（テンプレートの ${…} の中）は見えない。
 */
const fs = require('fs');
const path = require('path');
const PUB = path.join(__dirname, '..', 'public');

const PAGES = ['index.html', 'search-tool.html', 'prep-dashboard.html', 'prep-start.html', 'prep-workbench.html', 'account-page.html', 'account-student-page.html', 'pdf-page.html', 'pdf-pricing-page.html', 'pastel-page.html', 'biblue-page.html', 'biblered-page.html'];
const CSS_FILES = ['css/layout.css', 'css/fishgate.css', 'css/prep-nav.css', 'css/pastel.css', 'css/biblue.css', 'css/red-reader.css', 'css/biblered.css', 'css/hebrew-search.css'];
const JS_DIRS = ['app', 'assets/js'];
const PART = /^app-(btn|input|card|menu|menu-item)$/;
const SHAPE = /^(border(-(top|right|bottom|left))?(-(color|style|width|radius))?|border-(top|bottom)-(left|right)-radius|background(-color)?|box-shadow|font|font-size|font-weight|min-height|height)$/;
/* 状態のクラス（部品の側が形を決める。画面側では別の要素にも使う名前） */
const STATE = /^(on|open|active|current|visible|off|disabled|ok|err|primary|danger|go|is-.+|has-.+|\d.*)$/;

/* 例外：[ファイル, セレクタ, 宣言, 理由] */
const ALLOW = require('./shared-parts-exceptions.json');

let ng = 0;
const check = (name, ok, detail) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '\n      ' + detail : ''}`); };
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
const walk = (d) => fs.readdirSync(path.join(PUB, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : []));

/* CSS → [{ sel, decls }]（@media・@supports の中も平らにする） */
function rules(css) {
  const out = [];
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let i = 0;
  (function block() {
    let head = '';
    while (i < css.length) {
      const c = css[i++];
      if (c === '{') {
        const h = head.trim(); head = '';
        if (/^@(media|supports|layer|container)/.test(h)) block();
        else {
          const end = css.indexOf('}', i);
          if (h.startsWith('@')) { let n = 1; while (n && i < css.length) { const k = css[i++]; if (k === '{') n++; else if (k === '}') n--; } }
          else { out.push({ sel: h.replace(/\s+/g, ' '), body: css.slice(i, end) }); i = end + 1; }
        }
      } else if (c === '}') return;
      else if (c === ';') head = '';
      else head += c;
    }
  })();
  return out;
}
const splitTop = (s) => { const r = []; let d = 0, b = ''; for (const c of s) { if (c === '(') d++; if (c === ')') d--; if (c === ',' && !d) { r.push(b); b = ''; } else b += c; } r.push(b); return r.map((x) => x.trim()); };
/* 最後の要素（結合子で区切った末尾）。:not(…) と擬似要素の規則は対象にしない */
const lastCompound = (s) => { let d = 0, k = 0; for (let j = 0; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')') d--; else if (!d && /[\s>+~]/.test(s[j])) k = j + 1; } return s.slice(k).replace(/:not\([^)]*\)/g, '').replace(/:has\(.*\)/g, ''); };

const sheets = PAGES.map((p) => [p, [...read(p).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')])
  .concat(CSS_FILES.map((f) => [f, read(f)]))
  .concat([['assets/js/account-badge.js', (read('assets/js/account-badge.js').match(/const CSS = `([\s\S]*?)`/) || [])[1] || '']]);

/* ---- A ---- */
const comp = rules(read('css/components.css'));
for (const n of ['btn', 'input', 'card', 'menu', 'menu-item']) check(`A 正の形が components.css にある：.app-${n}`, comp.some((r) => r.sel === `.app-${n}`));

/* ---- 共通部品と一緒に付いているクラス ---- */
const mates = new Map();
const sources = PAGES.concat(JS_DIRS.flatMap(walk)).concat(fs.readdirSync(path.join(PUB, 'assets/i18n')).filter((f) => f.endsWith('.json')).map((f) => 'assets/i18n/' + f));
let uses = 0;
for (const f of sources) {
  /* id で形を書いている場合も見る（同じタグに id と共通部品のクラスがあるもの） */
  for (const m of read(f).matchAll(/<[a-z]+\b[^>]*>/g)) {
    const id = /\sid="([\w-]+)"/.exec(m[0]); const part = /class="[^"]*\b(app-(?:btn|input|card|menu-item|menu))\b/.exec(m[0]);
    if (id && part) mates.set('#' + id[1], part[1]);
  }
  for (const m of read(f).matchAll(/class(?:Name)?\s*=\s*\\?(["'`])((?:(?!\1)[^\n\\])*)/g)) {
    const cls = m[2].replace(/\$\{[^}]*\}/g, ' ').split(/[\s"'+]+/).filter(Boolean);
    const part = cls.find((c) => PART.test(c));
    if (!part) continue;
    uses++;
    for (const c of cls) if (/^[a-z][\w-]*$/i.test(c) && !c.startsWith('app-') && !STATE.test(c)) mates.set(c, part);
  }
}
check(`B 共通部品を使っている箇所を拾えている（${uses} か所・画面側のクラス ${mates.size} 種）`, uses > 150 && mates.size > 60);

/* ---- B ---- */
const used = new Set(); const bad = []; let looked = 0;
for (const [file, css] of sheets) {
  for (const r of rules(css)) {
    for (const s of splitTop(r.sel)) {
      const last = lastCompound(s);
      if (/::/.test(last) || /:not\(\.app-/.test(s)) continue;   /* 擬似要素・「共通部品でないもの」だけの規則 */
      const names = [...last.matchAll(/\.([\w-]+)/g)].map((m) => m[1]).concat([...last.matchAll(/#[\w-]+/g)].map((m) => m[0]));
      const direct = names.some((n) => /^app-(btn|input|card(--|$)|menu)/.test(n));
      if (!direct && !names.some((n) => mates.has(n))) continue;
      looked++;
      for (const d of r.body.split(';')) {
        const p = d.split(':')[0].trim().toLowerCase();
        if (!SHAPE.test(p)) continue;
        if (p === 'height' && /100%/.test(d)) continue;   /* 並びの高さそろえは置き方 */
        if (p === 'font-size' && names.every((n) => !mates.has(n) || mates.get(n) === 'app-card')) continue;   /* カードは中の文の大きさを決めない（部品の側に宣言が無い） */
        const hit = ALLOW.findIndex((a) => a.file === file && a.selector === s && a.props.includes(p));
        if (hit >= 0) { used.add(hit); continue; }
        bad.push(`${file}: ${s} { ${d.trim()} }`);
      }
    }
  }
}
check(`B 画面側の CSS に形の上書きが無い（見た規則 ${looked}）`, looked > 50 && !bad.length, bad.join('\n      '));
/* ---- C ---- */
check(`C 例外 ${ALLOW.length} 件は、すべて実在の規則を指し、理由がある`, ALLOW.every((a, i) => used.has(i) && a.reason), ALLOW.filter((a, i) => !used.has(i) || !a.reason).map((a) => `${a.file}: ${a.selector}`).join(' / '));

console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
process.exit(ng ? 1 : 0);
